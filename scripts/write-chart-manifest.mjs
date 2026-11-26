// Writes test-data/charts.json and test-data/variant-jobs.json from chart-fixtures.mjs.
// Run after generating base images: node scripts/write-chart-manifest.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { manifestCharts, variantJobs } from './chart-fixtures.mjs';

const note = 'Full-image OCR benchmark. Every image records its source, axis order and true values. Same-template variants (compression, rescale, blur) share a group and never straddle dev/heldout. Generate: scripts/generate-excel-fixtures.ps1, node scripts/generate-web-fixtures.mjs, node scripts/write-chart-manifest.mjs, python scripts/make_chart_variants.py.';

const charts = manifestCharts();
const ids = new Set();
for (const chart of charts) {
  if (ids.has(chart.id)) throw new Error(`duplicate chart id: ${chart.id}`);
  ids.add(chart.id);
}

await mkdir('test-data', { recursive: true });
await writeFile('test-data/charts.json', JSON.stringify({ note, charts }, null, 2) + '\n');
await writeFile('test-data/variant-jobs.json', JSON.stringify({ jobs: variantJobs() }, null, 2) + '\n');

const counts = charts.reduce((acc, chart) => {
  acc[chart.split] = (acc[chart.split] ?? 0) + 1;
  return acc;
}, {});
console.log(`charts: ${charts.length}`, counts);
console.log(`variant jobs: ${variantJobs().length}`);