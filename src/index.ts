import type { IDisposable, ITerminalAddon, Terminal } from '@xterm/xterm';
import { Settler } from './settle.ts';

export interface ReadoutOptions {
  /** How long output must be quiet before finished lines are read. */
  quietMs?: number;
  /** Most lines to read at once. Older ones are counted, not read. */
  maxLines?: number;
  /** Opens the text view. Same format as aria-keyshortcuts. */
  key?: string;
}

/** Old entries are dropped from the live region. Removals are not announced. */
const KEEP = 50;

const HIDDEN = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'pre-line',
};

const matches = (event: KeyboardEvent, shortcut: string) => {
  const parts = shortcut.split('+');
  return (
    event.key === parts.pop() &&
    event.altKey === parts.includes('Alt') &&
    event.ctrlKey === parts.includes('Control') &&
    event.shiftKey === parts.includes('Shift') &&
    event.metaKey === parts.includes('Meta')
  );
};

/** Reads finished terminal output to screen readers: `term.loadAddon(new Readout())`. */
export class Readout implements ITerminalAddon {
  private readonly options: Required<ReadoutOptions>;
  private readonly cleanup: (() => void)[] = [];
  private term: Terminal | undefined;
  private region: HTMLElement | undefined;
  private dialog: HTMLDialogElement | undefined;

  constructor(options: ReadoutOptions = {}) {
    this.options = { quietMs: 150, maxLines: 20, key: 'Alt+F2', ...options };
  }

  activate(term: Terminal): void {
    this.term = term;
    if (term.element) this.mount(term, term.element);
    else {
      // Loaded before term.open(): wait for the first render.
      const ready: IDisposable = term.onRender(() => {
        ready.dispose();
        if (term.element) this.mount(term, term.element);
      });
      this.cleanup.push(() => ready.dispose());
    }
  }

  dispose(): void {
    for (const undo of this.cleanup.splice(0)) undo();
    this.region?.remove();
    this.dialog?.remove();
  }

  /** Open the whole buffer as plain text. Escape closes it and focus goes back where it was. */
  open(): void {
    if (!this.term || !this.region || this.dialog) return;
    const doc = this.region.ownerDocument;
    const dialog = doc.createElement('dialog');
    dialog.className = 'readout-view';
    dialog.setAttribute('aria-label', 'Terminal text');

    const text = doc.createElement('textarea');
    text.readOnly = true;
    text.autofocus = true;
    text.rows = this.term.rows;
    text.cols = this.term.cols;
    text.spellcheck = false;
    text.setAttribute('aria-label', 'Terminal text, read only');
    text.value = this.text();

    const close = doc.createElement('button');
    close.textContent = 'Close';
    close.addEventListener('click', () => dialog.close());

    dialog.append(text, close);
    // The browser has already returned focus by now. Do not move it again.
    dialog.addEventListener('close', () => {
      dialog.remove();
      this.dialog = undefined;
    });
    doc.body.append(dialog);
    this.dialog = dialog;
    dialog.showModal();
    text.setSelectionRange(text.value.length, text.value.length);
    text.scrollTop = text.scrollHeight;
  }

  private mount(term: Terminal, element: HTMLElement) {
    const region = element.ownerDocument.createElement('div');
    region.className = 'readout-live';
    region.setAttribute('role', 'log');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-label', 'Terminal output');
    Object.assign(region.style, HIDDEN);
    element.append(region);
    this.region = region;

    const settler = new Settler(
      term,
      {
        lines: (lines) => this.say(this.shorten(lines)),
        done: (code) => this.say(code === undefined ? 'Command done' : `Command done, exit code ${code}`),
      },
      this.options.quietMs,
    );

    const onKey = (event: KeyboardEvent) => {
      if (!matches(event, this.options.key)) return;
      event.preventDefault();
      event.stopPropagation();
      this.open();
    };
    // Capture, so the key never reaches the program in the terminal.
    element.addEventListener('keydown', onKey, true);
    term.textarea?.setAttribute('aria-keyshortcuts', this.options.key);

    this.cleanup.push(
      () => settler.dispose(),
      () => element.removeEventListener('keydown', onKey, true),
      () => term.textarea?.removeAttribute('aria-keyshortcuts'),
    );
  }

  private say(text: string) {
    if (!this.region) return;
    const entry = this.region.ownerDocument.createElement('div');
    entry.textContent = text;
    this.region.append(entry);
    while (this.region.childElementCount > KEEP) this.region.firstElementChild?.remove();
  }

  private shorten(lines: string[]) {
    const extra = lines.length - this.options.maxLines;
    return (extra > 0 ? [`${extra} earlier lines not read`, ...lines.slice(extra)] : lines).join('\n');
  }

  private text() {
    const buffer = this.term!.buffer.active;
    let text = '';
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i)!;
      const wraps = buffer.getLine(i + 1)?.isWrapped;
      text += line.translateToString(!wraps) + (wraps ? '' : '\n');
    }
    return text.trimEnd();
  }
}
