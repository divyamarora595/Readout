/** Text that only exists while something is in progress. */
const FRAMES = [
  /[\u2800-\u28ff]/g, // npm: braille spinner
  /(?<=\.\.\. (?:[-\\|/] )*)[-\\|/](?= |$)/gm, // pip: - \ | / spinner after "..."
  /[━╸╺]+ ([\d.]+)\/(?!\1\b)/g, // pip: a bar that is not full yet
  /\d+% \(\d+\/\d+\)(?:, [\d.]+ [KMG]iB \| [\d.]+ [KMG]iB\/s)?(?!, (?:done|[\d.]))/g, // git: a percentage without "done"
];

export const countFrames = (text: string) => FRAMES.reduce((sum, frame) => sum + (text.match(frame)?.length ?? 0), 0);
