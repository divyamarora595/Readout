// Plays each recording to the real VoiceOver on this Mac and saves every phrase
// it speaks. Usage: npm run voiceover, or add -- --dry to rehearse without VoiceOver.
//
// First tick "Allow VoiceOver to be controlled with AppleScript" in VoiceOver
// Utility, General. Keep the demo window in front while it runs: VoiceOver reads
// whatever is in front, and that ends up in the results.
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { countFrames } from '../tests/frames.ts';

const dry = process.argv.includes('--dry');
const path = (file) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The call behind Command F5. */
const START = `ObjC.bindFunction("dlopen", ["void *", ["char *", "int"]]);
$.dlopen("/usr/lib/libScreenReader.dylib", 1);
ObjC.bindFunction("_ScreenReaderStart", ["void", ["int"]]);
$._ScreenReaderStart(0);`;

/** Prints the last phrase each time it changes, until it is killed. */
const LISTEN = `set seen to ""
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

const ask = (command) =>
  execFileSync('osascript', ['-e', `with timeout of 10 seconds\ntell application "VoiceOver" to ${command}\nend timeout`], { encoding: 'utf8' });

const isOn = () => {
  try {
    execFileSync('pgrep', ['-x', 'VoiceOver']);
    return true;
  } catch {
    return false;
  }
};

async function start() {
  execFileSync('osascript', ['-l', 'JavaScript', '-e', START], { stdio: 'ignore' });
  for (let tries = 0; ; tries++) {
    await sleep(3000);
    try {
      return ask('return content of last phrase');
    } catch (error) {
      if (tries === 8) throw error;
    }
  }
}

async function listen(browser, recording, reader) {
  const page = await browser.newPage();
  await page.goto('http://localhost:5195/');
  await page.bringToFront();
  await page.getByRole('radio', { name: reader }).check();
  if (!dry) await sleep(4000);

  let heard = '';
  const listener = dry ? undefined : spawn('osascript', ['-e', LISTEN]);
  listener?.stderr.setEncoding('utf8').on('data', (data) => (heard += data));
  const phrases = () => heard.split('<phrase>').slice(1).map((phrase) => phrase.trim()).filter(Boolean);

  await page.getByRole('button', { name: recording, exact: true }).click();
  await page.locator('.shell[data-state=done]').waitFor({ timeout: 60_000 });

  // Speech takes longer than output. Stop once nothing new has come for a while.
  const limit = Date.now() + 120_000;
  for (let count = -1, last = Date.now(); !dry && Date.now() < limit; await sleep(500)) {
    if (phrases().length !== count) [count, last] = [phrases().length, Date.now()];
    const done = phrases().some((phrase) => phrase.includes('Command done, exit code'));
    if (Date.now() - last > (done ? 5000 : 20_000)) break;
  }
  listener?.kill();
  await page.close();
  return phrases();
}

if (!dry && isOn()) throw new Error('VoiceOver is already on. Turn it off first, so this does not disturb you.');
const server = await createServer({ root: path('demo'), configFile: path('demo/vite.config.ts'), server: { port: 5195 }, logLevel: 'error' });
const results = [];
try {
  await server.listen();
  if (!dry) await start();
  const browser = await chromium.launch({ channel: 'chrome', headless: dry });
  for (const recording of ['npm install', 'pip install', 'git clone']) {
    for (const reader of ['Readout', 'screenReaderMode']) {
      const phrases = await listen(browser, recording, reader);
      const text = phrases.join('\n');
      results.push({ recording, reader, framesSpoken: countFrames(text) > 0, exitCodeSpoken: text.includes('Command done, exit code 0'), phrases });
      console.log(`${recording}, ${reader}: ${phrases.length} phrases, frames spoken: ${countFrames(text) > 0}`);
    }
  }
  if (!dry) {
    const system = `macOS ${execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()}`;
    const saved = { measured: new Date().toISOString(), screenReader: 'VoiceOver', system, browser: `Chrome ${browser.version()}`, results };
    writeFileSync(path('docs/results/voiceover.json'), JSON.stringify(saved, null, 2) + '\n');
  }
} finally {
  if (!dry && isOn()) ask('quit');
}
process.exit();
