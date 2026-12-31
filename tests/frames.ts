/**
 * Text that only exists while something is in progress, as printed or as spoken.
 * NVDA says "1 percent (2 slash 193)" for "1% (2/193)".
 */
const FRAMES = [
  /[\u2800-\u28ff]/g, // npm: braille spinner
  /(?<=\.\.\. (?:(?:[-\\|/]|slash|backslash|bar) )*)(?:[-\\|/]|slash|backslash|bar)(?= |$)/gm, // pip: - \ | / spinner after "..."
  /[━╸╺]+ ([\d.]+)(?:\/| slash )(?!\1\b)/g, // pip: a bar that is not full yet
  /\d+(?:%| percent) \(\d+(?:\/| slash )\d+\)(?:, [\d.]+ [KMG]i ?B (?:\| )?[\d.]+ [KMG]i ?B(?:\/| slash )s)?(?!, (?:done|[\d.]))/g, // git: a percentage without "done"
];

export const countFrames = (text: string) => FRAMES.reduce((sum, frame) => sum + (text.match(frame)?.length ?? 0), 0);
