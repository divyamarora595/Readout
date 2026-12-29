// Decides which terminal lines are finished. No DOM in here, so it also runs
// on @xterm/headless.
import type { IDisposable, IMarker, Terminal } from '@xterm/xterm';

export type SettleTerminal = Pick<Terminal, 'buffer' | 'parser' | 'registerMarker' | 'onLineFeed'>;

export interface SettleEvents {
  /** Finished lines, oldest first, each reported once. */
  lines(lines: string[]): void;
  /** A command ended. The code is undefined when the shell did not send one. */
  done(exitCode: number | undefined): void;
}

/** How long rows inside a redrawn block must rest before they count as finished. */
const REDRAW_REST_MS = 2000;

/** Bars, box borders and braille spinners are drawings, not words. */
const DRAWING = /[\u2500-\u259f\u2800-\u28ff]+/g;

export const speakable = (line: string) => line.replace(DRAWING, ' ').replace(/\s+/g, ' ').trim();

/**
 * A line is finished when the cursor has moved below it and the output has
 * been quiet for a moment. Two things keep a redraw out:
 *
 * - The cursor's own line is never read. One line spinners and progress bars
 *   live there, however long they pause.
 * - When a program moves the cursor up, it is about to repaint. Rows from there
 *   down are held until the command ends or the block rests.
 */
export class Settler implements IDisposable {
  private readonly term: SettleTerminal;
  private readonly events: SettleEvents;
  private readonly quietMs: number;
  private readonly disposables: IDisposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** First row not read yet. A marker, because rows shift as scrollback is trimmed. */
  private next: IMarker | undefined;
  /** Top row of the block being repainted. */
  private held: IMarker | undefined;
  private repainting = false;
  private atPrompt = false;
  /** Set by the first C mark. Without it a shell never says where output starts. */
  private marksOutput = false;
  private running = false;

  constructor(term: SettleTerminal, events: SettleEvents, quietMs = 150) {
    this.term = term;
    this.events = events;
    this.quietMs = quietMs;
    this.next = this.mark(this.cursor);

    const { parser } = term;
    const move = (final: string, target: (n: number) => number) =>
      parser.registerCsiHandler({ final }, (params) => this.movedTo(target(Number(params[0]) || 1)));

    this.disposables.push(
      term.onLineFeed(() => {
        if (this.ignoring) return;
        this.repainting = false;
        this.wait(this.quietMs);
      }),
      move('A', (n) => this.cursor - n),
      move('F', (n) => this.cursor - n),
      move('H', (n) => this.top + n - 1),
      move('f', (n) => this.top + n - 1),
      move('d', (n) => this.top + n - 1),
      parser.registerEscHandler({ final: 'M' }, () => this.movedTo(this.cursor - 1)),
      parser.registerCsiHandler({ final: 'J' }, (params) => {
        if (!this.ignoring && Number(params[0]) >= 2) this.startAt(this.top);
        return false;
      }),
      parser.registerOscHandler(133, (data) => {
        this.shellMark(data);
        return false;
      }),
    );
  }

  /** Report every finished line that has not been reported yet. */
  settle(): void {
    if (this.ignoring) return;
    this.report(Math.min(this.cursor, this.heldRow));
    if (this.held) this.wait(REDRAW_REST_MS, () => this.release());
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.next?.dispose();
    this.held?.dispose();
    for (const d of this.disposables) d.dispose();
  }

  private get top() {
    return this.term.buffer.normal.baseY;
  }

  private get cursor() {
    return this.top + this.term.buffer.normal.cursorY;
  }

  private get heldRow() {
    return this.held ? Math.max(0, this.held.line) : Infinity;
  }

  /** Full screen programs and the shell's own line editor are not output. */
  private get ignoring() {
    return this.atPrompt || this.term.buffer.active.type === 'alternate';
  }

  private mark(row: number) {
    return this.term.registerMarker(row - this.cursor);
  }

  private startAt(row: number) {
    this.next?.dispose();
    this.next = this.mark(row);
    this.held?.dispose();
    this.held = undefined;
    this.repainting = false;
  }

  private wait(ms: number, then = () => this.settle()) {
    clearTimeout(this.timer);
    this.timer = setTimeout(then, ms);
  }

  private release() {
    this.held?.dispose();
    this.held = undefined;
    this.settle();
  }

  private movedTo(target: number): false {
    const row = Math.max(this.top, target);
    if (this.ignoring || row >= this.cursor) return false;
    // Several moves up with no new line between them belong to one repaint.
    if (!this.repainting || row < this.heldRow) {
      this.held?.dispose();
      this.held = this.mark(row);
    }
    this.repainting = true;
    // Rows that were already read are about to change, so read them again later.
    if (this.next && this.next.line > row) {
      this.next.dispose();
      this.next = this.mark(row);
    }
    this.wait(this.quietMs);
    return false;
  }

  private shellMark(data: string) {
    const [kind, code] = data.split(';');
    if (kind === 'A' && this.marksOutput) {
      this.atPrompt = true;
      clearTimeout(this.timer);
    } else if (kind === 'C') {
      this.atPrompt = false;
      this.marksOutput = true;
      this.running = true;
      this.startAt(this.cursor);
    } else if (kind === 'D' && this.running) {
      clearTimeout(this.timer);
      this.running = false;
      this.held?.dispose();
      this.held = undefined;
      // The last line may have no line break, so include the cursor's line.
      this.report(this.cursor + 1);
      this.events.done(code ? Number(code) : undefined);
    }
  }

  private report(until: number) {
    const buffer = this.term.buffer.normal;
    // A trimmed marker reads -1: everything still in the buffer came after it.
    let row = Math.max(0, this.next?.line ?? 0);
    const start = row;
    const lines: string[] = [];
    while (row < until) {
      let end = row + 1;
      while (buffer.getLine(end)?.isWrapped) end++;
      if (end > until) break;
      let text = '';
      for (let i = row; i < end; i++) text += buffer.getLine(i)?.translateToString(i === end - 1) ?? '';
      text = speakable(text);
      if (text) lines.push(text);
      row = end;
    }
    if (row !== start) {
      this.next?.dispose();
      this.next = this.mark(row);
    }
    if (lines.length) this.events.lines(lines);
  }
}
