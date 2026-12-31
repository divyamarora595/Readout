import { execFile, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
set seen to ""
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

function listenToVoiceOver() {
  const script = spawn('osascript', ['-e', LISTEN]);
  let heard = '';
  script.stderr.setEncoding('utf8').on('data', (data) => (heard += data));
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

interface Result { recording: string; reader: string; frames: number; phrases: string[] }

// On disk, because Playwright starts a new process after a failed test.
const FILE = 'test-results/speech.jsonl';
const save = (result: Result) => {
  mkdirSync('test-results', { recursive: true });
  appendFileSync(FILE, JSON.stringify(result) + '\n');
};
const load = (): Result[] => readFileSync(FILE, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

for (const recording of recordings) {
  for (const reader of readers) {
    test(`${recording}, read by ${reader}`, async ({ page, screenReader }) => {
      await page.goto('/');
      await page.getByRole('radio', { name: reader }).check();
      await screenReader.navigateToWebContent();

      let phrases: string[];
      if (mac) {
        // Guidepup only looks at VoiceOver after an action ends, which would
        // miss anything spoken while the recording plays.
        const voiceOver = listenToVoiceOver();
        try {
          await play(page, recording);
          // Speech takes longer than output. Stop once it has been silent for a while.
          for (let count = -1; count !== voiceOver.phrases().length; await page.waitForTimeout(15_000)) {
            count = voiceOver.phrases().length;
            if (voiceOver.phrases().some((phrase) => DONE.test(phrase))) break;
          }
          phrases = voiceOver.phrases();
        } finally {
          voiceOver.stop();
        }
      } else {
        const { spokenPhrase } = await screenReader.capture(() => play(page, recording), { capture: true });
        phrases = spokenPhrase.split(/(?<!\.)\. /);
      }

      save({ recording, reader, frames: countFrames(phrases.join('\n')), phrases });
      console.log(`${recording} / ${reader}\n${phrases.map((phrase) => `  > ${phrase}`).join('\n')}`);

      expect(phrases.length).toBeGreaterThan(0);
      if (reader === 'Readout') {
        expect(countFrames(phrases.join('\n'))).toBe(0);
        expect(phrases.join('\n')).toMatch(DONE);
      }
    });
  }
}

test('the same check does hear frames from screenReaderMode', () => {
  // NVDA does not speak the npm spinner, so only the other two must have frames.
  for (const { recording, reader, frames } of load()) {
    if (reader === 'screenReaderMode' && recording !== 'npm install') expect(frames, recording).toBeGreaterThan(0);
  }
});

test.afterAll(async ({ browser }) => {
  const { stdout: version } = mac
    ? await promisify(execFile)('sw_vers', ['-productVersion'])
    : { stdout: release() };
  const saved = {
    measured: new Date().toISOString(),
    screenReader: mac ? 'VoiceOver' : 'NVDA',
    system: `${mac ? 'macOS' : 'Windows'} ${version.trim()}`,
    browser: `Chromium ${browser.version()}`,
    results: load(),
  };
  writeFileSync(`test-results/speech-${mac ? 'voiceover' : 'nvda'}.json`, JSON.stringify(saved, null, 2) + '\n');
});
