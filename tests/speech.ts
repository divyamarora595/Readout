import { execFile, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { release } from 'node:os';
import { promisify } from 'node:util';
import { screenReaderTest as test } from '@guidepup/playwright';
import { expect, type Page } from '@playwright/test';
import { countFrames } from './frames.ts';

// Plays each recording to a real screen reader and keeps every phrase it
// speaks: NVDA on Windows, VoiceOver on macOS. Runs in GitHub Actions, see
// .github/workflows/speech.yml.
const recordings = ['npm install', 'pip install', 'git clone'];
const readers = ['Readout', 'screenReaderMode'];
const mac = process.platform === 'darwin';
const DONE = /Command done, exit code 0/;

/** Prints VoiceOver's last phrase each time it changes, until it is killed. */
const LISTEN = `
tell application "VoiceOver" to set seen to content of last phrase
log "<ready>"
repeat
  try
    tell application "VoiceOver" to set phrase to content of last phrase
    if phrase is not seen then
      set seen to phrase
      log "<phrase>" & phrase
    end if
  end try
  delay 0.03
end repeat`;

async function listenToVoiceOver() {
  const script = spawn('osascript', ['-e', LISTEN]);
  let heard = '';
  script.stderr.setEncoding('utf8').on('data', (data) => (heard += data));
  await expect.poll(() => heard, { timeout: 30_000 }).toContain('<ready>');
  return {
    phrases: () => heard.split('<phrase>').slice(1).map((phrase) => phrase.trim()).filter(Boolean),
    stop: () => script.kill(),
  };
}

async function play(page: Page, recording: string) {
  await page.getByRole('button', { name: recording, exact: true }).click();
  await expect(page.locator('.shell')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  await page.waitForTimeout(2500); // both readers are done with their timers by now
}

/** Guidepup only looks at VoiceOver after an action ends, which would miss anything spoken during it. */
async function playToVoiceOver(page: Page, recording: string) {
  const voiceOver = await listenToVoiceOver();
  try {
    await play(page, recording);
    // Speech takes longer than output. Stop once it has been silent for a while.
    const limit = Date.now() + 120_000;
    for (let count = -1; count !== voiceOver.phrases().length && Date.now() < limit; await page.waitForTimeout(15_000)) {
      count = voiceOver.phrases().length;
      if (voiceOver.phrases().some((phrase) => DONE.test(phrase))) break;
    }
    return voiceOver.phrases();
  } finally {
    voiceOver.stop();
  }
}

interface Result { recording: string; reader: string; frames: number; phrases: string[] }

async function save(results: Result[], browser: string) {
  const system = mac ? `macOS ${(await promisify(execFile)('sw_vers', ['-productVersion'])).stdout.trim()}` : `Windows ${release()}`;
  const saved = { measured: new Date().toISOString(), screenReader: mac ? 'VoiceOver' : 'NVDA', system, browser: `Chromium ${browser}`, results };
  mkdirSync('test-results', { recursive: true });
  writeFileSync(`test-results/speech-${mac ? 'voiceover' : 'nvda'}.json`, JSON.stringify(saved, null, 2) + '\n');
}

// One test, because VoiceOver often fails to start a second time on GitHub's Macs.
test('a screen reader speaks finished lines and no frames', async ({ page, screenReader, browser }) => {
  const results: Result[] = [];
  try {
    for (const recording of recordings) {
      for (const reader of readers) {
        await test.step(`${recording}, read by ${reader}`, async () => {
          await page.goto('/');
          await page.getByRole('radio', { name: reader }).check();
          await screenReader.navigateToWebContent();
          const phrases = mac
            ? await playToVoiceOver(page, recording)
            : (await screenReader.capture(() => play(page, recording), { capture: true })).spokenPhrase.split(/(?<!\.)\. /);
          const text = phrases.join('\n');
          results.push({ recording, reader, frames: countFrames(text), phrases });
          console.log(`${recording} / ${reader}\n${phrases.map((phrase) => `  > ${phrase}`).join('\n')}`);
        });
      }
    }
  } finally {
    await save(results, browser.version());
  }

  for (const { recording, reader, frames, phrases } of results) {
    const name = `${recording}, read by ${reader}`;
    if (reader === 'Readout') {
      expect.soft(frames, name).toBe(0);
      expect.soft(phrases.join('\n'), name).toMatch(DONE);
    } else if (recording !== 'npm install') {
      // The same check does hear frames here. NVDA does not speak the npm spinner.
      expect.soft(frames, name).toBeGreaterThan(0);
    } else {
      expect.soft(phrases.length, name).toBeGreaterThan(0);
    }
  }
});
