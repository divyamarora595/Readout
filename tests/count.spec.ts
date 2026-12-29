import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser } from '@playwright/test';
import headless from '@xterm/headless';
import { speakable } from '../src/settle.ts';

// Counts what reaches the live region while the demo plays each recording at
// real speed. The observer is added by this test and shares no code with the demo.
const recordings = { 'npm install': 'npm-install', 'pip install': 'pip-install', 'git clone': 'git-clone' };
const readers = ['Readout', 'screenReaderMode'];

/** Text that only exists while something is in progress. */
const FRAMES = [
  /[\u2800-\u28ff]/g, // npm: braille spinner
  /(?<=\.\.\. (?:[-\\|/] )*)[-\\|/](?= |$)/gm, // pip: - \ | / spinner after "..."
  /[━╸╺]+ ([\d.]+)\/(?!\1\b)/g, // pip: a bar that is not full yet
  /\d+% \(\d+\/\d+\)(?:, [\d.]+ [KMG]iB \| [\d.]+ [KMG]iB\/s)?(?!, (?:done|[\d.]))/g, // git: a percentage without "done"
];
const countFrames = (text: string) => FRAMES.reduce((sum, frame) => sum + (text.match(frame)?.length ?? 0), 0);

const load = (file: string): string =>
  readFileSync(new URL(`../fixtures/${file}.cast`, import.meta.url), 'utf8')
    .trim().split('\n').slice(1).map((line) => JSON.parse(line)[2]).join('');

const printed = (raw: string) =>
  raw.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]|[\b\r]/g, '');

async function finalScreen(raw: string) {
  const term = new headless.Terminal({ cols: 80, rows: 24, allowProposedApi: true });
  await new Promise<void>((resolve) => term.write(raw, resolve));
  const lines: string[] = [];
  for (let i = 0; i < term.buffer.normal.length; i++) {
    const line = term.buffer.normal.getLine(i)!;
    if (line.isWrapped) lines[lines.length - 1] += line.translateToString(true);
    else lines.push(line.translateToString(true));
  }
  return new Set(lines.map(speakable));
}

async function listen(browser: Browser, baseURL: string, reader: string, recording: string) {
  const page = await browser.newPage({ baseURL });
  await page.addInitScript(() => {
    const updates: string[] = ((window as any).updates = []);
    const text = (nodes: NodeList) => [...nodes].map((node) => node.textContent).join('');
    new MutationObserver((records) => {
      for (const { target, addedNodes, removedNodes } of records) {
        if (!addedNodes.length || !(target as Element).matches?.('[aria-live]')) continue;
        const [now, before] = [text(addedNodes), text(removedNodes)];
        updates.push(before && now.startsWith(before) ? now.slice(before.length) : now);
      }
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goto('/');
  await page.getByRole('radio', { name: reader }).check();
  await page.getByRole('button', { name: recording, exact: true }).click();
  await expect(page.locator('.shell')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  await page.waitForTimeout(2500); // both readers are done with their timers by now
  const updates: string[] = await page.evaluate(() => (window as any).updates);
  await page.close();
  return updates;
}

test('spinner and progress frames never reach the live region', async ({ browser, baseURL }) => {
  const results = await Promise.all(
    Object.entries(recordings).map(async ([name, file]) => {
      const raw = load(file);
      const [readout, xterm] = await Promise.all(readers.map((reader) => listen(browser, baseURL!, reader, name)));
      const screen = await finalScreen(raw);
      const strays = readout.flatMap((update) => update.split('\n'))
        .filter((line) => !screen.has(line) && !line.startsWith('Command done'));
      return {
        recording: `fixtures/${file}.cast`,
        framesInRecording: countFrames(printed(raw)),
        readout: { updates: readout.length, frames: countFrames(readout.join('\n')), linesNotOnFinalScreen: strays.length, text: readout },
        screenReaderMode: { updates: xterm.length, frames: countFrames(xterm.join('')), text: xterm },
      };
    }),
  );

  console.table(results.map((r) => ({
    recording: r.recording, frames: r.framesInRecording,
    'Readout updates': r.readout.updates, 'Readout frames': r.readout.frames, 'Readout strays': r.readout.linesNotOnFinalScreen,
    'xterm updates': r.screenReaderMode.updates, 'xterm frames': r.screenReaderMode.frames,
  })));

  if (process.env.SAVE_RESULTS) {
    const { version } = JSON.parse(readFileSync(new URL('../node_modules/@xterm/xterm/package.json', import.meta.url), 'utf8'));
    const saved = { measured: new Date().toISOString(), browser: `Chrome ${browser.version()}`, xterm: version, results };
    writeFileSync(new URL('../docs/results/live-region.json', import.meta.url), JSON.stringify(saved, null, 2) + '\n');
  }

  for (const { framesInRecording, readout, screenReaderMode } of results) {
    expect(framesInRecording).toBeGreaterThan(5);
    expect(screenReaderMode.frames).toBeGreaterThan(0); // the counter does see frames
    expect(readout.updates).toBeGreaterThan(1);
    expect(readout.frames).toBe(0);
    expect(readout.linesNotOnFinalScreen).toBe(0);
    expect(readout.text.at(-1)).toBe('Command done, exit code 0');
  }
});
