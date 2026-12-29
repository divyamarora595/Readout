import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, mock, test } from 'node:test';
import headless from '@xterm/headless';
import { Settler, speakable, type SettleTerminal } from '../src/settle.ts';

const A = '\x1b]133;A\x07', B = '\x1b]133;B\x07', C = '\x1b]133;C\x07';
const D = (code: number) => `\x1b]133;D;${code}\x07`;

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
  // xterm.js leaves the delay out, which the mock clock does not treat as zero.
  const mocked = globalThis.setTimeout as (fn: () => void, ms: number) => NodeJS.Timeout;
  globalThis.setTimeout = ((fn: () => void, ms = 0) => mocked(fn, ms)) as typeof setTimeout;
});
afterEach(() => mock.timers.reset());

/** A terminal on a fake clock, so a 45 second recording replays at once. */
function setup(options: { scrollback?: number } = {}) {
  const term = new headless.Terminal({ cols: 80, rows: 24, allowProposedApi: true, ...options });
  const said: string[] = [];
  const settler = new Settler(term as unknown as SettleTerminal, {
    lines: (lines) => said.push(...lines),
    done: (code) => said.push(`done ${code}`),
  });
  const pass = (ms: number) => {
    for (let i = 0; i < ms; i++) mock.timers.tick(1);
  };
  const write = (data: string, ms = 0) => {
    term.write(data);
    pass(1 + ms);
  };
  return { term, said, settler, write };
}

test('a spinner line is read once, when it is finished', () => {
  const { said, write } = setup();
  write('Installing ... -', 1000);
  for (const frame of '\\|/-\\|/') write(`\b \b${frame}`, 1000);
  assert.deepEqual(said, []);
  write('\b \bdone\r\n', 200);
  assert.deepEqual(said, ['Installing ... done']);
});

test('a finished line is read while a spinner keeps running below it', () => {
  const { said, write } = setup();
  write('warning: old package\r\n');
  for (let i = 0; i < 10; i++) write(`\r\x1b[K${'⠋⠙⠹⠸'[i % 4]}`, 80);
  assert.deepEqual(said, ['warning: old package']);
});

test('a block that is repainted is held, then read once in its final form', () => {
  const { said, write } = setup();
  write(`${C}pulling\r\na: 0%\r\nb: 0%\r\n`, 20);
  for (const n of [25, 50, 75]) write(`\x1b[2A\x1b[2Ka: ${n}%\r\n\x1b[2Kb: ${n}%\r\n`, 400);
  assert.deepEqual(said, ['pulling']);
  write(`\x1b[2A\x1b[2Ka: ok\r\n\x1b[2Kb: ok\r\n${D(0)}`);
  assert.deepEqual(said, ['pulling', 'a: ok', 'b: ok', 'done 0']);
});

test('a line that was read and then repainted is read again in its new form', () => {
  const { said, write } = setup();
  write(`${C}a: waiting\r\n`, 400);
  write(`\x1b[1A\x1b[2Ka: ok\r\n${D(0)}`);
  assert.deepEqual(said, ['a: waiting', 'a: ok', 'done 0']);
});

test('a repainted block is read after a rest when the shell sends no markers', () => {
  const { said, write } = setup();
  write('a: 0%\r\n', 20);
  write('\x1b[1A\x1b[2Ka: ok\r\n', 1000);
  assert.deepEqual(said, []);
  write('', 1500);
  assert.deepEqual(said, ['a: ok']);
});

test('a wrapped line is read as one line, and not before it ends', () => {
  const { said, write } = setup();
  const long = 'word '.repeat(40).trim();
  write(long, 500);
  assert.deepEqual(said, []);
  write('\r\n', 200);
  assert.deepEqual(said, [long]);
});

test('trimmed scrollback loses no line that was still on time', () => {
  const { said, write } = setup({ scrollback: 5 });
  const all: string[] = [];
  for (let i = 0; i < 60; i++) {
    all.push(`line ${i}`);
    write(`line ${i}\r\n`, 160);
  }
  assert.deepEqual(said, all);
});

test('output after a clear is read', () => {
  const { said, write } = setup();
  write('one\r\ntwo\r\n', 200);
  write('\x1b[H\x1b[2J\x1b[3Jthree\r\n', 200);
  assert.deepEqual(said, ['one', 'two', 'three']);
});

test('full screen programs are not read', () => {
  const { said, write } = setup();
  write('\x1b[?1049h~ vim\r\n~\r\n~\r\n', 300);
  write('\x1b[?1049lback\r\n', 200);
  assert.deepEqual(said, ['back']);
});

test('the prompt is not read, and output without a line break comes before the exit code', () => {
  const { said, write } = setup();
  write(`${A}$ ${B}printf hi\r\n${C}hi${D(0)}${A}$ ${B}false\r\n${C}${D(1)}${A}$ ${B}`, 300);
  assert.deepEqual(said, ['hi', 'done 0', 'done 1']);
});

test('a shell that never marks output is still read', () => {
  const { said, write } = setup();
  write(`${A}> ${B}dir\r\nfile.txt\r\n${A}> ${B}`, 200);
  assert.deepEqual(said, ['> dir', 'file.txt']);
});

test('dispose stops everything', () => {
  const { said, settler, write } = setup();
  write('one\r\n');
  settler.dispose();
  write('two\r\n', 300);
  assert.deepEqual(said, []);
});

for (const name of ['npm-install', 'pip-install', 'git-clone']) {
  test(`${name}: reads exactly the lines left on screen, once each`, () => {
    const { term, said, write } = setup();
    const [, ...events] = readFileSync(new URL(`../fixtures/${name}.cast`, import.meta.url), 'utf8')
      .trim().split('\n').map((line) => JSON.parse(line));
    events.forEach(([at, , data], i) => write(data, Math.round(((events[i + 1]?.[0] ?? at) - at) * 1000)));

    const left: string[] = [];
    const buffer = term.buffer.normal;
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i)!;
      const text = line.translateToString(true);
      if (line.isWrapped) left[left.length - 1] += text;
      else left.push(text);
    }
    const output = left.filter((line) => !line.startsWith('$ ') && line !== '$').map(speakable).filter(Boolean);
    assert.ok(output.length > 3);
    assert.deepEqual(said, [...output, 'done 0']);
  });
}
