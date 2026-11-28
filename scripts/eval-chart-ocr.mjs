/**
 * Full-image OCR evaluation against test-data/charts.json.
 *
 * Runs the browser code path from src/lib/extract.ts (createImageBitmap ->
 * canvas -> getImageData) inside Chromium served by Vite, then calls
 * readLabeledBarsDetailed from src/lib/chartOcr.ts.
 *
 * Usage:
 *   node scripts/eval-chart-ocr.mjs --label baseline --out test-data/results/baseline.json
 *   node scripts/eval-chart-ocr.mjs --splits heldout --label after
 */
import { createServer } from 'vite';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : args[at + 1];
};
const label = arg('label', 'run');
const outFile = arg('out', `test-data/results/${label}.json`);
const splits = arg('splits', '').split(',').filter(Boolean);
const only = arg('only', '').split(',').filter(Boolean);
const dumpDir = arg('dump-dir', '');
const dumpImage = args.includes('--dump-image');
const port = Number(arg('port', '5199'));

const manifestFile = arg('manifest', 'test-data/charts.json');
const knownSafeRejections = new Set(arg('known-safe-rejections', '').split(',').filter(Boolean));
const manifest = JSON.parse(await readFile(path.join(root, manifestFile), 'utf8'));
const charts = manifest.charts.filter((chart) => (!splits.length || splits.includes(chart.split)) &&
  (!only.length || only.includes(chart.id)));
if (!charts.length) throw new Error('charts.json has no charts matching --splits/--only');

const server = await createServer({
  root,
  logLevel: 'error',
  server: { port, strictPort: true, open: false },
});
await server.listen();
const baseUrl = server.resolvedUrls?.local?.[0] ?? `http://localhost:${port}/`;

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(String(err)));
await page.goto(baseUrl);

async function recognize(url, dump, keepImage) {
  return page.evaluate(async ({ url, dump, keepImage }) => {
    const ocr = await import('/src/lib/chartOcr.ts');
    const { recognizeBitmap, fitImageScale } = await import('/src/lib/extract.ts');
    const { default: model } = await import('/src/data/chart-digit-model-finetuned.json');
    const response = await fetch(url);
    if (!response.ok) throw new Error(`fetch ${url}: ${response.status}`);
    const blob = await response.blob();
    const wallStart = performance.now();
    const bitmap = await createImageBitmap(blob);
    try {
      const result = await recognizeBitmap(bitmap);
      const wallMs = performance.now() - wallStart;
      const crops = [];
      let imageDataUrl = null;
      if (dump || keepImage) {
        const scale = fitImageScale(bitmap.width, bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('no 2d context');
        context.imageSmoothingQuality = 'high';
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        if (keepImage) imageDataUrl = canvas.toDataURL('image/png');
        if (dump) {
          const debugRun = ocr.readLabeledBarsDetailed(context.getImageData(0, 0, canvas.width, canvas.height), model);
          const crop = (box, factor, name) => {
            const width = Math.max(1, box.right - box.left), height = Math.max(1, box.bottom - box.top);
            const target = document.createElement('canvas');
            target.width = width * factor;
            target.height = height * factor;
            const targetContext = target.getContext('2d');
            targetContext.imageSmoothingEnabled = false;
            targetContext.drawImage(canvas, box.left, box.top, width, height, 0, 0, target.width, target.height);
            crops.push({ name, dataUrl: target.toDataURL('image/png') });
          };
          debugRun.debug.items.forEach((item, index) => {
            crop(item.valueWindow, 4, `bar${index}-window`);
            (item.value.glyphs ?? []).forEach((glyph, glyphIndex) => {
              crop(glyph, 8, `bar${index}-glyph${glyphIndex}-${glyph.kind}${glyph.digit ?? ''}`);
            });
            crop(item.categoryWindow, 4, `bar${index}-category-window`);
            (item.category.glyphs ?? []).forEach((glyph, glyphIndex) => {
              crop(glyph, 8, `bar${index}-category-glyph${glyphIndex}-${glyph.kind}${glyph.digit ?? ''}`);
            });
          });
        }
      }

      return {
        width: result.width,
        height: result.height,
        sourceWidth: result.sourceWidth,
        sourceHeight: result.sourceHeight,
        scale: result.scale,
        retried: result.retried,
        ms: result.ms,
        wallMs,
        rows: result.run.rows,
        error: result.run.error,
        debug: result.run.debug,
        crops,
        imageDataUrl,
      };
    } finally {
      bitmap.close();
    }
  }, { url, dump, keepImage });
}

const reasonStep = {
  'band-missing': 'locate-label',
  'band-too-far': 'locate-label',
  'band-too-tall': 'locate-label',
  'too-many-glyphs': 'segment',
  'off-center': 'segment',
  'glyph-shape': 'segment',
  'low-score': 'digit-classify',
  'format': 'format/decimal',
};

const sameValue = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9;

function diagnose(chart, result) {
  const debug = result.debug;
  const steps = new Set();
  if (debug.barError) steps.add('find-bars');
  const expected = chart.values;
  const rows = result.rows;
  if (!debug.barError && rows.length !== expected.length) steps.add('bar-count');
  const barNotes = [];
  for (let i = 0; i < Math.min(rows.length, expected.length); i++) {
    const item = debug.items[i];
    const got = rows[i].value;
    if (got === null) {
      const reason = item?.value.reason ?? 'band-missing';
      steps.add(reasonStep[reason] ?? 'locate-label');
      barNotes.push({ bar: i, expected: expected[i], got: null, reason, window: item?.valueWindow });
      continue;
    }
    if (sameValue(got, expected[i])) continue;
    const expectedText = String(expected[i]);
    const gotText = String(got);
    const decimalDiffers = (expectedText.includes('.') !== gotText.includes('.')) ||
      (expectedText.split('.')[1]?.length ?? 0) !== (gotText.split('.')[1]?.length ?? 0);
    steps.add(decimalDiffers ? 'format/decimal' : 'digit-classify');
    barNotes.push({
      bar: i,
      expected: expected[i],
      got,
      reason: decimalDiffers ? 'decimal-mismatch' : 'wrong-digits',
      glyphs: item?.value.glyphs,
    });
  }
  return { steps: [...steps], barNotes };
}

const results = [];
const evaluationErrors = [];
for (const [index, chart] of charts.entries()) {
  const url = `/${chart.file.replace(/\\/g, '/')}`;
  let result;
  try {
    result = await recognize(url, Boolean(dumpDir), dumpImage);
  } catch (err) {
    evaluationErrors.push({ id: chart.id, error: String(err) });
    result = { rows: [], error: String(err), debug: { barError: null, items: [] }, ms: 0 };
  }
  if (dumpDir && (result.crops?.length || result.imageDataUrl)) {
    const dir = path.resolve(dumpDir, chart.id);
    await mkdir(dir, { recursive: true });
    for (const crop of result.crops ?? []) {
      await writeFile(path.join(dir, `${crop.name}.png`), Buffer.from(crop.dataUrl.split(',')[1], 'base64'));
    }
    if (result.imageDataUrl) {
      await writeFile(path.join(dir, 'prepared.png'), Buffer.from(result.imageDataUrl.split(',')[1], 'base64'));
    }
  }
  results.push({ chart, result });
  process.stderr.write(`\r[eval] ${index + 1}/${charts.length} ${chart.id}            `);
}
process.stderr.write('\n');

await browser.close();
await server.close();

function summarize(subset) {
  const accept = subset.filter(({ chart }) => chart.expect === 'values');
  const reject = subset.filter(({ chart }) => chart.expect !== 'values');
  const totals = {
    acceptImages: accept.length,
    fullCorrect: 0,
    expectedValues: 0,
    correct: 0,
    wrong: 0,
    blank: 0,
    missedBars: 0,
    extraBars: 0,
    structureErrors: 0,
    rejectedUnexpectedly: 0,
    knownSafeRejections: 0,
    categoryCorrect: 0,
    categoryChecked: 0,
    labelTotal: 0,
    labelCorrect: 0,
    labelWrong: 0,
    labelBlank: 0,
    labelFlagged: 0,
    labelSilentWrong: 0,
    labelWrongFlagged: 0,
    labelCorrectFlagged: 0,
    valueFlagged: 0,
    valueSilentWrong: 0,
    valueWrongFlagged: 0,
    valueCorrectFlagged: 0,
    bothFull: 0,
    msTotal: 0,
    wallMsTotal: 0,
  };
  const stageCounts = {};
  for (const { chart, result } of accept) {
    const expected = chart.values;
    const rows = result.rows;
    const diagnosis = diagnose(chart, result);
    for (const step of diagnosis.steps) stageCounts[step] = (stageCounts[step] ?? 0) + 1;
    totals.expectedValues += expected.length;
    totals.msTotal += result.ms ?? 0;
    totals.wallMsTotal += result.wallMs ?? 0;
    if (result.error || !rows.length) {
      if (knownSafeRejections.has(chart.id) && result.error && !result.debug?.barError &&
          rows.length === expected.length && rows.every((row) => row.value === null)) totals.knownSafeRejections++;
      else totals.rejectedUnexpectedly++;
    }
    const missed = Math.max(0, expected.length - rows.length);
    totals.missedBars += missed;
    totals.blank += missed;
    totals.extraBars += Math.max(0, rows.length - expected.length);
    if (rows.length !== expected.length) totals.structureErrors++;
    let allCorrect = rows.length === expected.length;
    for (let i = 0; i < Math.min(rows.length, expected.length); i++) {
      const got = rows[i].value;
      const flagged = Boolean(rows[i].valueNeedsReview);
      if (flagged) totals.valueFlagged++;
      if (got === null) {
        totals.blank++;
        allCorrect = false;
      } else if (sameValue(got, expected[i])) {
        totals.correct++;
        if (flagged) totals.valueCorrectFlagged++;
      } else {
        totals.wrong++;
        allCorrect = false;
        if (flagged) totals.valueWrongFlagged++;
        else totals.valueSilentWrong++;
      }
    }
    if (rows.length !== expected.length) allCorrect = false;
    if (allCorrect) totals.fullCorrect++;
    const axis = chart.axis ?? [];
    let labelsAllCorrect = rows.length === expected.length && axis.length === expected.length;
    for (let i = 0; i < expected.length; i++) {
      totals.labelTotal++;
      const label = rows[i]?.label;
      const flagged = Boolean(rows[i]?.labelNeedsReview);
      if (flagged) totals.labelFlagged++;
      if (label === undefined || /^第 \d+ 项$/.test(label)) {
        totals.labelBlank++;
        labelsAllCorrect = false;
      } else if (label === axis[i]) {
        totals.labelCorrect++;
        if (flagged) totals.labelCorrectFlagged++;
      } else {
        totals.labelWrong++;
        labelsAllCorrect = false;
        if (flagged) totals.labelWrongFlagged++;
        else totals.labelSilentWrong++;
      }
      const expectedLabel = axis[i];
      if (expectedLabel === undefined) continue;
      totals.categoryChecked++;
      if (label === expectedLabel) totals.categoryCorrect++;
    }
    if (allCorrect && labelsAllCorrect) totals.bothFull++;
  }
  const rejectTotals = { images: reject.length, correctRejections: 0, details: [] };
  for (const { chart, result } of reject) {
    const allNull = result.rows.length > 0 && result.rows.every((row) => row.value === null);
    const rejected = !evaluationErrors.some((entry) => entry.id === chart.id) &&
      Boolean(result.error) && (Boolean(result.debug?.barError) || allNull || result.rows.length === 0);
    if (rejected) rejectTotals.correctRejections++;
    rejectTotals.details.push({
      id: chart.id,
      expect: chart.expect,
      bars: result.rows.length,
      error: result.error,
      rejected,
    });
  }
  const filled = totals.correct + totals.wrong;
  return {
    ...totals,
    fullCorrectRate: accept.length ? totals.fullCorrect / accept.length : null,
    coverage: totals.expectedValues ? filled / totals.expectedValues : null,
    misreadRate: filled ? totals.wrong / filled : null,
    blankShare: totals.expectedValues ? totals.blank / totals.expectedValues : null,
    wrongShare: totals.expectedValues ? totals.wrong / totals.expectedValues : null,
    structureErrorRate: accept.length ? totals.structureErrors / accept.length : null,
    categoryAccuracy: totals.categoryChecked ? totals.categoryCorrect / totals.categoryChecked : null,
    labelAccuracy: totals.labelTotal ? totals.labelCorrect / totals.labelTotal : null,
    labelMisreadRate: totals.labelCorrect + totals.labelWrong
      ? totals.labelWrong / (totals.labelCorrect + totals.labelWrong)
      : null,
    labelBlankShare: totals.labelTotal ? totals.labelBlank / totals.labelTotal : null,
    bothFullRate: accept.length ? totals.bothFull / accept.length : null,
    valueFlaggedShare: totals.expectedValues ? totals.valueFlagged / totals.expectedValues : null,
    labelFlaggedShare: totals.labelTotal ? totals.labelFlagged / totals.labelTotal : null,
    reviewShare: totals.expectedValues + totals.labelTotal
      ? (totals.valueFlagged + totals.labelFlagged) / (totals.expectedValues + totals.labelTotal)
      : null,
    avgMs: accept.length ? totals.msTotal / accept.length : null,
    avgWallMs: accept.length ? totals.wallMsTotal / accept.length : null,
    stageCounts,
    rejection: rejectTotals,
  };
}

const perChart = results.map(({ chart, result }) => {
  const diagnosis = chart.expect === 'values' ? diagnose(chart, result) : { steps: [], barNotes: [] };
  const rows = result.rows;
  return {
    id: chart.id,
    split: chart.split,
    group: chart.group,
    file: chart.file,
    expect: chart.expect,
    source: chart.source,
    expectedAxis: chart.axis,
    expectedValues: chart.values ?? null,
    detectedBars: rows.length,
    values: rows.map((row) => row.value),
    labels: rows.map((row) => row.label),
    labelNeedsReview: rows.map((row) => Boolean(row.labelNeedsReview)),
    labelReviewReasons: rows.map((row) => row.labelReviewReason ?? null),
    labelCandidates: rows.map((row) => row.labelCandidate ?? null),
    valueNeedsReview: rows.map((row) => Boolean(row.valueNeedsReview)),
    valueReviewReasons: rows.map((row) => row.valueReviewReason ?? null),
    valueCandidates: rows.map((row) => row.valueCandidate ?? null),
    error: result.error,
    barError: result.debug?.barError ?? null,
    steps: diagnosis.steps,
    barNotes: diagnosis.barNotes,
    debug: {
      candidateCount: result.debug?.candidateCount,
      groupSizes: result.debug?.groupSizes,
      bars: result.debug?.bars,
      items: result.debug?.items?.map((item) => ({
        box: item.box,
        valueWindow: item.valueWindow,
        value: { text: item.value.text, reason: item.value.reason, band: item.value.band, glyphs: item.value.glyphs },
        categoryWindow: item.categoryWindow,
        category: {
          text: item.category.text,
          reason: item.category.reason,
          band: item.category.band,
          glyphs: item.category.glyphs,
        },
      })),
    },
    retried: result.retried ?? false,
    image: { width: result.width, height: result.height, sourceWidth: result.sourceWidth, sourceHeight: result.sourceHeight, scale: result.scale },
    ms: result.ms,
    wallMs: result.wallMs,
  };
});

const groups = { all: summarize(results) };
for (const split of new Set(charts.map((chart) => chart.split))) {
  groups[split] = summarize(results.filter(({ chart }) => chart.split === split));
}

const model = await readFile(path.join(root, 'src/data/chart-digit-model-finetuned.json'));
const verifier = await readFile(path.join(root, 'src/data/chart-digit-model.json'));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const modelBytes = model.length;
const report = {
  label, date: new Date().toISOString(), modelBytes, modelSha256: digest(model),
  verifierBytes: verifier.length, verifierSha256: digest(verifier), manifestFile,
  splits, groups, charts: perChart, evaluationErrors, pageErrors,
};
await mkdir(path.dirname(path.join(root, outFile)), { recursive: true });
await writeFile(path.join(root, outFile), JSON.stringify(report, null, 2));
if (pageErrors.length) {
  console.log('page errors:', pageErrors);
}

const pct = (value) => value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(2)}%`;
console.log(`\n== ${label} ==  model ${modelBytes} bytes  ->  ${outFile}`);
for (const [name, summary] of Object.entries(groups)) {
  if (!summary.acceptImages && !summary.rejection.images) continue;
  console.log(
    `${name.padEnd(10)} accept ${summary.acceptImages}, full ${summary.fullCorrect}/${summary.acceptImages} (${pct(summary.fullCorrectRate)}), ` +
    `coverage ${pct(summary.coverage)}, misread ${summary.wrong}/${summary.correct + summary.wrong} (${pct(summary.misreadRate)}), ` +
    `blank ${summary.blank}/${summary.expectedValues} (${pct(summary.blankShare)}), ` +
    `missed/extra ${summary.missedBars}/${summary.extraBars}, cat ${pct(summary.categoryAccuracy)}, ` +
    `${summary.avgMs?.toFixed(1)} ms OCR / ${summary.avgWallMs?.toFixed(1)} ms end-to-end, stages ${JSON.stringify(summary.stageCounts)}, ` +
    `labels ${summary.labelCorrect}/${summary.labelWrong}/${summary.labelBlank} (flagged ${summary.labelFlagged}, silent ${summary.labelSilentWrong}), ` +
    `values flagged ${summary.valueFlagged} (silent ${summary.valueSilentWrong}, correct-but-flagged ${summary.valueCorrectFlagged}), ` +
    `both ${summary.bothFull}/${summary.acceptImages}, ` +
    `reject ${summary.rejection.correctRejections}/${summary.rejection.images}`,
  );
}
if (evaluationErrors.length || pageErrors.length) {
  console.error('OCR evaluation could not run cleanly:', evaluationErrors, pageErrors);
  process.exitCode = 1;
}
if (args.includes('--gate')) {
  const g = groups.all;
  const failures = [
    [g.valueSilentWrong, 'unflagged wrong values'],
    [g.labelSilentWrong, 'unflagged wrong labels'],
    [g.structureErrors, 'supported images with missing or extra bars'],
    [g.rejectedUnexpectedly, 'unexpected rejections'],
    [g.rejection.images - g.rejection.correctRejections, 'unsupported images accepted'],
  ].filter(([count]) => count > 0);
  if (g.expectedValues && g.correct / g.expectedValues < 0.8) failures.push([1, 'correct value coverage under 80%']);
  if (failures.length) {
    console.error('OCR acceptance failed:', failures);
    process.exitCode = 1;
  }
}
