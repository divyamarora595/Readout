# Brief

Build Readout, an open source add on for xterm.js that makes terminals usable with screen readers.

**What it does.** It reads only settled lines to the screen reader through a polite live region, so spinner and progress frames are never announced. It announces command done with the exit code using OSC 133 markers. A key opens the terminal buffer as plain focusable text. One call adds it to any xterm.js terminal.

**Why it exists.** Apps with a built in terminal draw output to a canvas. A screen reader hears nothing, or hears every redraw. xterm.js screenReaderMode streams output into an assertive live region. VS Code has Accessible View but only inside VS Code. Search GitHub again for 3 different queries before you start, name what you find in the README, and if a project already does the core job, stop and tell me.

**Hardest part.** Telling a redraw from new output. Read the xterm buffer after 150 ms of quiet and send finished lines only. Keep this core logic apart from the interface.

**Test it with proof.** Record a real npm install stream, a pip install stream and a git clone stream into fixtures. Run them through the demo with Playwright and count live region updates. The claim to prove is that spinner and progress frames reach the live region zero times, compared with plain xterm.js screenReaderMode. Save the counts in the repo. Never fake a number or a screenshot.

**Demo app.** Dark base, thin translucent glass panels, 20px blur, 1px light border, soft inner highlight. One amber accent. Minimal, few things on screen, a thin side panel that shows what the screen reader would say, as text. Big headline, small muted text, mono font for technical detail. Spring easing with a small overshoot, popups scale 0.9 to 1 and fade in about 300 ms, layers fade about 400 ms. Every animation shows a state change. Success gets one short glow pulse. Contrast 4.5 to 1 or better, full keyboard use, visible focus, reduced motion turns all motion off. Real data in screenshots, no lorem ipsum.

**Quality gate before any push.** Fresh clone, install, run, works. Tests pass. Accessibility scan has no serious issues and the result is saved in the repo. Lighthouse numbers in the README are real and dated. 4 to 6 real screenshots in docs/screenshots taken with Playwright of the running app. After the final commit run the app once more and check the screenshots match. If the gate fails, do not push, tell me what failed and fix it first.

**README.** Order is name and one line, hero screenshot, why it exists in 3 sentences, install and run in under 5 commands, features each with one real screenshot, how it compares to xterm.js screenReaderMode with real gaps and the real wins for the other tool, known limits, roadmap, license. Plain short sentences. License is MIT. Save this brief in docs/brief.md.
