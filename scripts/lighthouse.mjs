// Runs Lighthouse three times on the built demo and saves the scores with the date.
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { build, preview } from 'vite';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../demo', import.meta.url));
await build({ root, logLevel: 'warn' });
const server = await preview({ root, preview: { port: 5180, strictPort: true }, logLevel: 'warn' });

const RUNS = 3; // scores move between runs, so keep the median and list them all
const results = {};
let version;
for (const preset of ['mobile', 'desktop']) {
  const reports = [];
  for (let i = 0; i < RUNS; i++) {
    const { stdout } = await run('npx', [
      '-y', 'lighthouse@13.9.1', 'http://localhost:5180', '--output=json', '--quiet', '--chrome-flags=--headless=new',
      ...(preset === 'desktop' ? ['--preset=desktop'] : []),
    ], { maxBuffer: 64 * 1024 * 1024 });
    reports.push(JSON.parse(stdout));
  }
  version = reports[0].lighthouseVersion;
  const scores = {};
  for (const [id, { title }] of Object.entries(reports[0].categories)) {
    const runs = reports.map((report) => Math.round(report.categories[id].score * 100));
    scores[title] = { median: runs.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)], runs };
  }
  results[preset] = {
    fetched: reports.map((report) => report.fetchTime),
    scores,
    belowFull: [...new Set(reports.flatMap((report) => Object.values(report.audits).filter(({ score }) => score !== null && score < 1).map(({ id }) => id)))],
  };
}
await server.close();
writeFileSync(new URL('../docs/results/lighthouse.json', import.meta.url), JSON.stringify({ lighthouse: version, results }, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
