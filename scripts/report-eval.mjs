// Prints a compact failure report from an eval result written by eval-chart-ocr.mjs.
// Usage: node scripts/report-eval.mjs test-data/results/baseline.json
import { readFile } from 'node:fs/promises';

const file = process.argv[2] ?? 'test-data/results/baseline.json';
const report = JSON.parse(await readFile(file, 'utf8'));

const pct = (value) => value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`;
console.log(`\n${report.label} (${report.date.slice(0, 10)}) model ${report.modelBytes} bytes`);
for (const [split, summary] of Object.entries(report.groups)) {
  if (!summary.acceptImages && !summary.rejection.images) continue;
  console.log(`\n[${split}] full ${summary.fullCorrect}/${summary.acceptImages} (${pct(summary.fullCorrectRate)})  ` +
    `coverage ${pct(summary.coverage)}  misread ${summary.wrong}/${summary.correct + summary.wrong} (${pct(summary.misreadRate)})  ` +
    `blank ${summary.blank}/${summary.expectedValues} (${pct(summary.blankShare)})  ` +
    `structure errors ${summary.structureErrors}  missed/extra ${summary.missedBars}/${summary.extraBars}  ` +
    `labels ${summary.labelCorrect}/${summary.labelWrong}/${summary.labelBlank} (flagged ${summary.labelFlagged}, silent ${summary.labelSilentWrong})  ` +
    `values flagged ${summary.valueFlagged} (silent ${summary.valueSilentWrong}, correct-but-flagged ${summary.valueCorrectFlagged})  ` +
    `both ${summary.bothFull}/${summary.acceptImages}  ` +
    `cat ${pct(summary.categoryAccuracy)}  stage ${JSON.stringify(summary.stageCounts)}  ` +
    `reject ${summary.rejection.correctRejections}/${summary.rejection.images}`);
}

const failing = report.charts.filter((chart) => {
  if (chart.expect !== 'values') return chart.values.some((value) => value !== null) || Boolean(chart.error);
  return chart.detectedBars !== chart.expectedValues.length ||
    chart.values.some((value, i) => value !== chart.expectedValues[i]);
});
console.log(`\nFailures: ${failing.length}`);
for (const chart of failing) {
  console.log(`\n- ${chart.id} [${chart.split}/${chart.group}] bars ${chart.detectedBars}/${chart.expectedValues?.length} steps ${JSON.stringify(chart.steps)}`);
  console.log(`  expected ${JSON.stringify(chart.expectedValues)}`);
  console.log(`  got      ${JSON.stringify(chart.values)} labels ${JSON.stringify(chart.labels)}`);
  if (chart.error) console.log(`  error: ${chart.error}`);
  if (chart.barError) console.log(`  barError: ${chart.barError}`);
  const reasons = {};
  for (const [i, item] of (chart.debug.items ?? []).entries()) {
    const reason = item.value.reason;
    if (reason) reasons[reason] = (reasons[reason] ?? 0) + 1;
    if (reason || (item.value.text === null && chart.expect === 'values')) {
      console.log(`  bar ${i} window=${JSON.stringify(item.valueWindow)} band=${JSON.stringify(item.value.band)} reason=${reason} glyphs=${JSON.stringify((item.value.glyphs ?? []).map((g) => g.kind === 'point' ? '.' : `${g.digit}:${g.score?.toFixed(2)}`))}`);
    }
  }
  for (const note of chart.barNotes ?? []) {
    const glyphs = (note.glyphs ?? []).map((g) => g.kind === 'point' ? '.' : `${g.digit}:${g.score?.toFixed(2)}`).join(' ');
    console.log(`  note bar ${note.bar}: expected ${note.expected}, got ${note.got}, ${note.reason}${glyphs ? ` glyphs ${glyphs}` : ''}`);
  }
  if (chart.expect !== 'values') console.log(`  rejection ${chart.detectedBars ? (chart.values.every((v) => v === null) ? 'all blank' : 'NOT rejected') : 'no bars'}`);
}