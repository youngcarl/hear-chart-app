// Diagnostic: run the OCR at native scale and at the retry scale, keep both
// prepared images and print per-bar readings. Used for round-3 evidence.
// Usage: node scripts/diagnose-dual.mjs
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const manifest = JSON.parse(await readFile(path.join(root, 'test-data/round3-audit.json'), 'utf8'));
const wanted = new Set(['small-codes', 'tight-ten-bars', 'thin-thousands', 'large-mixed-width', 'condensed-grid']);
const charts = manifest.charts.filter((chart) => wanted.has(chart.id));

const outDir = path.resolve('.codex-cases/round3-diagnostics');
await mkdir(outDir, { recursive: true });

const server = await createServer({ root, logLevel: 'error', server: { port: 5202, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const page = await browser.newPage();
await page.goto(server.resolvedUrls.local[0]);

const results = [];
for (const chart of charts) {
  const attempts = await page.evaluate(async ({ url }) => {
    const ocr = await import('/src/lib/chartOcr.ts');
    const { fitImageScale } = await import('/src/lib/extract.ts');
    const { default: model } = await import('/src/data/chart-digit-model.json');
    const response = await fetch(url);
    if (!response.ok) throw new Error(`fetch ${url}: ${response.status}`);
    const bitmap = await createImageBitmap((await response.blob()));
    const prepare = (scale) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.imageSmoothingQuality = 'high';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return { canvas, image: context.getImageData(0, 0, canvas.width, canvas.height) };
    };
    const nativeScale = fitImageScale(bitmap.width, bitmap.height);
    const retryScale = Math.min(2, 1800 / Math.max(bitmap.width, bitmap.height));
    const attempts = {};
    for (const [name, scale] of [['native', nativeScale], ['retry', retryScale]]) {
      if (attempts[name] || (name === 'retry' && Math.abs(scale - nativeScale) < 0.01)) continue;
      const { canvas, image } = prepare(scale);
      const run = ocr.readLabeledBarsDetailed(image, model);
      attempts[name] = {
        scale,
        width: canvas.width,
        height: canvas.height,
        rows: run.rows,
        debug: run.debug,
        imageDataUrl: canvas.toDataURL('image/png'),
      };
    }
    bitmap.close();
    return attempts;
  }, { url: `/${chart.file}` });

  for (const [name, attempt] of Object.entries(attempts)) {
    await writeFile(path.join(outDir, `${chart.id}-${name}.png`), Buffer.from(attempt.imageDataUrl.split(',')[1], 'base64'));
    delete attempt.imageDataUrl;
  }
  console.log(`\n### ${chart.id}`);
  console.log(`expected values ${JSON.stringify(chart.values)}`);
  console.log(`expected axis   ${JSON.stringify(chart.axis)}`);
  for (const name of ['native', 'retry']) {
    const attempt = attempts[name];
    if (!attempt) continue;
    console.log(`${name} ${attempt.width}x${attempt.height} values ${JSON.stringify(attempt.rows.map((row) => row.value))}`);
    console.log(`${name} labels ${JSON.stringify(attempt.rows.map((row) => row.label))}`);
  }
  results.push({ chart, attempts });
}

await browser.close();
await server.close();
await writeFile(path.join(outDir, 'attempts.json'), JSON.stringify(results.map(({ chart, attempts }) => ({
  id: chart.id,
  expectedValues: chart.values,
  expectedAxis: chart.axis,
  attempts: Object.fromEntries(Object.entries(attempts).map(([name, attempt]) => [name, {
    scale: attempt.scale,
    width: attempt.width,
    height: attempt.height,
    rows: attempt.rows,
    debug: attempt.debug,
  }])),
})), null, 2));
console.log(`\nPrepared images: ${outDir}`);
