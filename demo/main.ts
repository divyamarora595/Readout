import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import git from '../fixtures/git-clone.cast?raw';
import npm from '../fixtures/npm-install.cast?raw';
import pip from '../fixtures/pip-install.cast?raw';
import { Readout } from '../src/index.ts';

const casts: Record<string, string> = { npm, pip, git };
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = $('.shell');
const said = $('.said');
const log = $('#log');
const count = $('#count');
const status = $('#status');
const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-cast]')];

let term: Terminal;
let readout: Readout;
let playing: AbortController | undefined;

function newTerminal() {
  term?.dispose();
  const useReadout = $<HTMLInputElement>('[name=reader]:checked').value === 'readout';
  term = new Terminal({
    cols: 80,
    rows: 24,
    disableStdin: true,
    allowTransparency: true,
    minimumContrastRatio: 6, // measured against a flat color, so leave room for the glass
    screenReaderMode: !useReadout,
    fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    fontSize: 13,
    lineHeight: 1.25,
    theme: { background: '#10141900', foreground: '#d9dee5', cursor: '#ffb454' },
  });
  // Nothing runs in this terminal, so Tab moves on instead of being typed.
  term.attachCustomKeyEventHandler((event) => event.key !== 'Tab');
  term.open($('#screen'));
  readout = new Readout();
  if (useReadout) term.loadAddon(readout);
  watch(term.element!.querySelector('[aria-live]')!);
}

/** Copy every live region update into the side panel. Nothing here is made up. */
function watch(region: Element) {
  log.replaceChildren();
  count.textContent = '0 updates';
  const text = (nodes: NodeList) => [...nodes].map((node) => node.textContent).join('');
  new MutationObserver((records) => {
    for (const { addedNodes, removedNodes } of records) {
      if (!addedNodes.length) continue;
      const [now, before] = [text(addedNodes), text(removedNodes)];
      show(before && now.startsWith(before) ? now.slice(before.length) : now);
    }
  }).observe(region, { childList: true });
}

function show(update: string) {
  const item = document.createElement('li');
  item.textContent = update.trim() || '(blank)';
  log.append(item);
  log.scrollTop = log.scrollHeight;
  const updates = log.childElementCount;
  count.textContent = `${updates} ${updates === 1 ? 'update' : 'updates'}`;
  if (update.startsWith('Command done')) item.className = 'done';
  if (update === 'Command done, exit code 0') said.classList.add('success');
}

async function play(name: string) {
  playing?.abort();
  const { signal } = (playing = new AbortController());
  const [head, ...events] = casts[name].trim().split('\n').map((line) => JSON.parse(line));
  const seconds = events.at(-1)[0].toFixed(1);
  const day = new Date(head.timestamp * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.cast === name));
  said.classList.remove('success');
  $('#command').textContent = head.command;
  status.textContent = `Playing ${seconds} s, recorded ${day}`;
  panel.dataset.state = 'playing';
  newTerminal();

  const start = performance.now();
  for (const [at, , data] of events) {
    const wait = at * 1000 - (performance.now() - start);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (signal.aborted) return;
    term.write(data);
  }
  status.textContent = `Finished in ${seconds} s, recorded ${day}`;
  panel.dataset.state = 'done';
}

for (const button of buttons) {
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => play(button.dataset.cast!));
}
for (const radio of document.querySelectorAll('[name=reader]')) {
  radio.addEventListener('change', () => {
    const current = buttons.find((button) => button.getAttribute('aria-pressed') === 'true');
    if (current) play(current.dataset.cast!);
    else newTerminal();
  });
}
$('#open').addEventListener('click', () => readout.open());
newTerminal();
