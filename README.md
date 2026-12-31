# Readout

An xterm.js add-on that reads finished terminal output to a screen reader and skips the spinners.

![The Readout demo after a real git clone. The terminal is on the left. A side panel lists the four updates a screen reader gets, ending with Command done, exit code 0.](docs/screenshots/hero.png)

## Why it exists

Web terminals draw their output, so a screen reader hears nothing unless the app does extra work. The built in option, `screenReaderMode`, sends every spinner frame and progress step to an assertive live region. VS Code solved this with Accessible View, but that only works inside VS Code.

## Install and run

You need Node 22.18 or newer.

```bash
git clone https://github.com/divyamarora595/Readout.git readout
cd readout
npm install
npm start
```

Open http://localhost:5173 and play a recording.

To add it to your own terminal, run `npm install github:divyamarora595/Readout`, then make one call:

```js
import { Terminal } from '@xterm/xterm';
import { Readout } from 'readout';

const term = new Terminal();
term.open(document.querySelector('#terminal'));
term.loadAddon(new Readout());
```

Options, with their defaults: `new Readout({ quietMs: 150, maxLines: 20, key: 'Alt+F2' })`.

## Features

### Reads finished lines only

Readout waits for 150 ms of quiet, then reads the lines the cursor has moved past. The line the cursor is on is never read, so a spinner can pause for as long as it likes. When a program moves the cursor up to repaint a block, that block is held until the command ends or it rests for two seconds. Below, pip's spinner is on screen and the side panel does not have it.

![pip install part way through. The terminal shows Installing build dependencies with a spinner. The side panel has only the four finished lines above it.](docs/screenshots/settled-lines.png)

### Says when a command is done

If the shell sends OSC 133 markers, Readout says `Command done, exit code 0` after the last line of output.

![The side panel at the end of pip install. The last entry is Command done, exit code 0.](docs/screenshots/exit-code.png)

### Opens the terminal as text

Press Alt and F2 in the terminal to open the whole buffer in a read only text box. Arrow keys, selection and copy work as they do in any text. Escape closes it and focus goes back where it was. On a Mac laptop, hold fn as well.

![The text view open over the demo, with the git clone output as plain text and a Close button.](docs/screenshots/text-view.png)

## Compared with screenReaderMode

Three real commands were recorded once, then played through the demo at real speed in both modes. A frame is text that only exists while something is in progress, such as `⠙` or `45% (87/193)`.

| Recording | Frames in it | Frames read by Readout | Frames read by screenReaderMode | Updates, Readout | Updates, screenReaderMode |
| --- | --- | --- | --- | --- | --- |
| `npm install eslint webpack` | 550 | **0** | 550 | 2 | 45 |
| `pip install numpy docopt` | 12 | **0** | 12 | 6 | 5 |
| `git clone` of express | 404 | **0** | 404 | 4 | 3 |

Measured on 29 December 2026 with Chrome 159 and xterm.js 6.0.0. The raw text of every update is in [live-region.json](docs/results/live-region.json). Update counts can move by one between runs. Run `npm run results` to measure again.

![The npm recording with screenReaderMode on. The side panel shows rows of braille spinner characters mixed in with the real output.](docs/screenshots/screen-reader-mode.png)

Where `screenReaderMode` falls short:

- It reads every frame.
- Its live region is assertive, so it interrupts other speech.
- It stops after 20 line breaks until the next key press.
- It does not say when a command ends or if it failed.

Where `screenReaderMode` is better:

- It is built in and looked after by the xterm.js team.
- It lets a screen reader move through the rows on screen without opening anything.
- It reads the line the cursor is on, so you hear questions like `Proceed (y/n)?`.
- It keeps working in full screen programs such as vim.
- It sent one update fewer than Readout for pip and for git.

Use one or the other. With both on, output is read twice.

### What else is out there

I searched GitHub on 29 December 2026 for `xterm screen reader`, `xterm.js accessibility addon`, `terminal aria-live screen reader`, `terminal screen reader`, `xterm accessibility` and `accessible terminal`. The first three found nothing. No xterm.js add-on that does this job turned up. The closest work:

- [BlindTerm](https://github.com/serrebidev/BlindTerm) is a Windows terminal for NVDA and JAWS. It also handles redraws and spinners. If you use Windows and can pick your terminal, look at it first. It cannot be added to a web app.
- [term-a11y](https://github.com/zaydea805/term-a11y) gives command line tools spinners and progress bars that read well. It fixes the program, not the terminal.
- [lector](https://github.com/n0ot/lector) is a screen reader for Unix terminals.
- [mint](https://github.com/Flameborn/mint) and [accessible-terminal](https://github.com/blindpro/accessible-terminal) are terminal apps for screen reader users.
- xterm.js has open work on its own live region: [polite mode](https://github.com/xtermjs/xterm.js/issues/6332) and [limits on redraw output](https://github.com/xtermjs/xterm.js/pull/6199).

## Test results

| Check | Result on 29 December 2026 |
| --- | --- |
| Accessibility scan, axe-core 4.14 | No violations in three states. [Details](docs/results/axe.json) |
| Lowest text contrast, measured from pixels | 5.28 to 1. [Details](docs/results/contrast.json) |
| VoiceOver on macOS 26.6, 31 December | With Readout it spoke no spinner or progress frame in the three recordings, and every exit code. With `screenReaderMode` it spoke frames in all three. [Details](docs/results/voiceover.json) |
| NVDA on Windows Server 2022, 30 December | With Readout it spoke no spinner or progress frame in the three recordings, and every exit code. With `screenReaderMode` it spoke progress frames for pip and git, and repeated the npm command line 44 times. [Details](docs/results/nvda.json) |
| Lighthouse 13.9.1, mobile and desktop | Performance 100, Accessibility 100, Best Practices 100, SEO 100, Agentic Browsing 50. [Details](docs/results/lighthouse.json) |

Lighthouse scores are the median of three runs on the built demo, served locally. Run `npm test` for all tests. The browser tests need Google Chrome. `npm run voiceover` repeats the VoiceOver check on a Mac.

## Known limits

- It has not been tested with JAWS.
- The NVDA and VoiceOver checks are automatic and only play the three recordings. People who use a screen reader every day have not tried it.
- The VoiceOver job in GitHub Actions often fails because no Mac is free or VoiceOver does not start. The VoiceOver result above is one run on one Mac.
- Text that waits on the cursor's line is not read. That includes questions like `Proceed (y/n)?`. The text view shows them.
- Output that never pauses is read when it stops. Only the last 20 lines are read, after a count of the lines left out.
- The first frame of a repainted block can be read if it rests for 150 ms before the first repaint. A block that stalls for two seconds can be read too.
- A finished progress bar is a finished line, so its last state is read once. For pip that is `5.3/5.3 MB 16.3 MB/s 0:00:00`.
- Exit codes need the OSC 133 C and D markers. Without them, prompts are read as output.
- Full screen programs and tab completion lists are not read.
- Tests ran in Chrome on macOS only.

## Roadmap

- Test with NVDA, JAWS and VoiceOver users and fix what they find.
- Read a question that waits on the cursor's line.
- Read long, steady output in steps.
- Jump between commands in the text view.
- Publish to npm.

## License

[MIT](LICENSE)
