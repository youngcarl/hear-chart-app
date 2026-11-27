import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const manifests = ['test-data/charts.json', 'test-data/round3-audit.json', 'round4-audit/dev.json', 'round4-audit/blind.json'];
const groups = await Promise.all(manifests.map(async (name) => {
  return JSON.parse(await readFile(path.join(root, name), 'utf8'));
}));
const charts = groups.flatMap((group) => group.charts).filter((chart) => chart.expect === 'values');
const server = await createServer({ root, logLevel: 'error', server: { port: Number(process.argv[2] ?? 5196), strictPort: true } });
await server.listen();

let browser;
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0]);
  const differences = await page.evaluate(async (charts) => {
    const { readLabeledBarsDetailed } = await import('/src/lib/chartOcr.ts');
    const { recognizeBitmap, fitImageScale } = await import('/src/lib/extract.ts');
    const { default: model } = await import('/src/data/chart-digit-model.json');
    const digitKey = (value) => String(value).replace('.', '').replace(/^0+/, '');

    function recognizeAtScale(bitmap, scale) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.imageSmoothingQuality = 'high';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return readLabeledBarsDetailed(context.getImageData(0, 0, canvas.width, canvas.height), model);
    }

    const observed = [];
    for (const chart of charts) {
      const response = await fetch('/' + chart.file);
      if (!response.ok) throw new Error('Cannot read fixture: ' + chart.file);
      const bitmap = await createImageBitmap(await response.blob());
      try {
        const actual = await recognizeBitmap(bitmap);
        if (!actual.retried) continue;
        const first = recognizeAtScale(bitmap, fitImageScale(bitmap.width, bitmap.height));
        const second = recognizeAtScale(bitmap, Math.min(2, 1800 / Math.max(bitmap.width, bitmap.height)));
        first.rows.forEach((row, index) => {
          const retry = second.rows[index]?.value;
          if (row.value === null || retry == null || retry === row.value || digitKey(retry) !== digitKey(row.value)) return;
          const used = actual.run.rows[index];
          observed.push({
            id: chart.id, bar: index + 1, expected: chart.values[index],
            native: row.value, retry, used: used.value, needsReview: Boolean(used.valueNeedsReview),
          });
        });
      } finally {
        bitmap.close();
      }
    }
    return observed;
  }, charts);

  for (const item of differences) console.log(JSON.stringify(item));
  console.log('Decimal-only disagreements:', differences.length, 'among', charts.length, 'labelled charts.');
} finally {
  await browser?.close();
  await server.close();
}
