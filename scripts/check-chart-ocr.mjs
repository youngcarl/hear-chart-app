// Run serially so the Vite server and browser release their resources per suite.
import { spawnSync } from 'node:child_process';
const cohorts = {
  'legacy-29': 'test-data/charts.json',
  'legacy-14': 'test-data/round3-audit.json',
  'dev': 'round4-audit/dev.json',
  'legacy-blind': 'round4-audit/blind.json',
  'acceptance': 'test-data/acceptance-nov28/manifest.json',
  'confirmation': 'test-data/acceptance-nov28/confirmation.json',
};
const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(cohorts)) {
  if (!Object.hasOwn(cohorts, name)) throw new Error('Unknown OCR suite: ' + name);
  const result = spawnSync(process.execPath, [
    'scripts/eval-chart-ocr.mjs', '--gate', '--label', name, '--manifest', cohorts[name],
    '--out', '.codex-cases/delivery/' + name + '.json',
    // Historical coverage losses were present before this checkpoint. Still
    // count these blanks against coverage and assert the detected bar counts.
    ...(name === 'legacy-29' ? ['--known-safe-rejections', 'web-dense-12-0.6x,web-narrow-16-0.6x'] : []),
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 1;
}
