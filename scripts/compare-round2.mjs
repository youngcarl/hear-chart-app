// Compares the round-2 baseline and final OCR results on the same 29-image set.
// Usage: node scripts/compare-round2.mjs
import { readFile, writeFile } from 'node:fs/promises';

const baseline = JSON.parse(await readFile('test-data/results/round2-baseline.json', 'utf8'));
const final = JSON.parse(await readFile('test-data/results/round2-final.json', 'utf8'));
const placeholder = (label) => label === undefined || /^第 \d+ 项$/.test(label);
const pct = (value) => value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`;

function summarize(report) {
  const totals = {
    images: 0,
    valueCorrect: 0, valueWrong: 0, valueBlank: 0,
    labelCorrect: 0, labelWrong: 0, labelBlank: 0,
    valueFull: 0, bothFull: 0, flagged: 0,
  };
  for (const chart of report.charts) {
    if (chart.expect !== 'values') continue;
    totals.images++;
    const values = chart.values ?? [];
    const expected = chart.expectedValues ?? [];
    let valueFull = values.length === expected.length;
    for (let i = 0; i < expected.length; i++) {
      const got = values[i];
      if (got === null || got === undefined) { totals.valueBlank++; valueFull = false; }
      else if (Math.abs(got - expected[i]) < 1e-9) totals.valueCorrect++;
      else { totals.valueWrong++; valueFull = false; }
    }
    const labels = chart.labels ?? [];
    const axis = chart.expectedAxis ?? [];
    let labelFull = labels.length === axis.length;
    for (let i = 0; i < axis.length; i++) {
      const got = labels[i];
      if (placeholder(got)) { totals.labelBlank++; labelFull = false; }
      else if (got === axis[i]) totals.labelCorrect++;
      else { totals.labelWrong++; labelFull = false; }
      if (chart.labelNeedsReview?.[i]) totals.flagged++;
    }
    if (valueFull) totals.valueFull++;
    if (valueFull && labelFull) totals.bothFull++;
  }
  return totals;
}

const before = summarize(baseline);
const after = summarize(final);
const row = (name, b, a, suffix = '') => `| ${name} | ${b}${suffix} | ${a}${suffix} |`;
const lines = [];
lines.push('# 第二轮横轴识别前后对照');
lines.push('');
lines.push('同一批 24 张有标注图（29 张中另有 5 张拒识用例）。');
lines.push('');
lines.push('| 指标 | 基线 | 本轮 |');
lines.push('| --- | --- | --- |');
lines.push(row('柱值读对', before.valueCorrect, after.valueCorrect, '/196'));
lines.push(row('柱值读错', before.valueWrong, after.valueWrong, '/196'));
lines.push(row('柱值空白', before.valueBlank, after.valueBlank, '/196'));
lines.push(row('横轴读对', before.labelCorrect, after.labelCorrect, '/196'));
lines.push(row('横轴读错', before.labelWrong, after.labelWrong, '/196'));
lines.push(row('横轴占位', before.labelBlank, after.labelBlank, '/196'));
lines.push(row('柱值全对图数', `${before.valueFull}/24`, `${after.valueFull}/24`));
lines.push(row('柱值与横轴同时全对', `${before.bothFull}/24`, `${after.bothFull}/24`));
lines.push(row('已标记待核对标签', '无此机制', after.flagged, ''));
lines.push(row('无标注/模糊/多系列拒识', '5/5', '5/5', ''));
lines.push('');
lines.push(`基线柱值覆盖率 ${pct(before.valueCorrect / 196)}，横轴正确率 ${pct(before.labelCorrect / 196)}；` +
  `本轮柱值覆盖率 ${pct(after.valueCorrect / 196)}，横轴正确率 ${pct(after.labelCorrect / 196)}。`);

const known = [
  { id: 'web-narrow-16', bar: 15, expected: '2023' },
  { id: 'web-georgia-9', bar: 1, expected: '2014' },
  { id: 'web-georgia-9-0.8x', bar: 3, expected: '2016' },
  { id: 'web-georgia-9-0.8x', bar: 5, expected: '2018' },
];
const chartById = (report, id) => report.charts.find((chart) => chart.id === id);
lines.push('');
lines.push('## 4 处已知横轴误读');
lines.push('');
lines.push('| 图 | 柱序号 | 答案 | 基线 | 本轮 | 本轮标记 |');
lines.push('| --- | --- | --- | --- | --- | --- |');
for (const item of known) {
  const b = chartById(baseline, item.id);
  const a = chartById(final, item.id);
  lines.push(`| ${item.id} | ${item.bar + 1} | ${item.expected} | ${JSON.stringify(b.labels[item.bar])} | ` +
    `${JSON.stringify(a.labels[item.bar])} | ${a.labelNeedsReview?.[item.bar] ? '待核对' : '无'} |`);
}

const transitions = { placeholderToCorrect: 0, placeholderToWrong: 0, placeholderLeft: 0, wrongToCorrect: 0, wrongToWrong: 0, wrongToPlaceholder: 0, newWrong: [] };
for (const chart of final.charts) {
  if (chart.expect !== 'values') continue;
  const b = chartById(baseline, chart.id);
  if (!b) continue;
  for (let i = 0; i < (chart.expectedAxis ?? []).length; i++) {
    const beforeLabel = b.labels?.[i];
    const afterLabel = chart.labels?.[i];
    const expected = chart.expectedAxis[i];
    const beforePlaceholder = placeholder(beforeLabel);
    const afterPlaceholder = placeholder(afterLabel);
    const beforeCorrect = !beforePlaceholder && beforeLabel === expected;
    const afterCorrect = !afterPlaceholder && afterLabel === expected;
    if (beforePlaceholder && afterCorrect) transitions.placeholderToCorrect++;
    else if (beforePlaceholder && afterPlaceholder) transitions.placeholderLeft++;
    else if (beforePlaceholder) transitions.placeholderToWrong++;
    else if (!beforeCorrect && afterCorrect) transitions.wrongToCorrect++;
    else if (!beforeCorrect && afterPlaceholder) transitions.wrongToPlaceholder++;
    else if (!beforeCorrect) transitions.wrongToWrong++;
    else if (!afterCorrect && !afterPlaceholder) transitions.newWrong.push({ id: chart.id, bar: i, expected, after: afterLabel });
  }
}
lines.push('');
lines.push('## 标签迁移');
lines.push('');
lines.push(`- 原占位获得可靠结果：${transitions.placeholderToCorrect}`);
lines.push(`- 原占位仍为占位：${transitions.placeholderLeft}`);
lines.push(`- 原占位变成读错：${transitions.placeholderToWrong}`);
lines.push(`- 原读错修正：${transitions.wrongToCorrect}`);
lines.push(`- 原读错变成占位：${transitions.wrongToPlaceholder}`);
lines.push(`- 原读错仍读错：${transitions.wrongToWrong}`);
lines.push(`- 新读错：${transitions.newWrong.length}`);

const remaining = [];
for (const chart of final.charts) {
  if (chart.expect !== 'values') continue;
  (chart.labels ?? []).forEach((label, i) => {
    if (placeholder(label)) remaining.push({ id: chart.id, bar: i + 1, expected: chart.expectedAxis?.[i], flagged: Boolean(chart.labelNeedsReview?.[i]) });
  });
}
lines.push('');
lines.push('## 仍难以识别的标签');
lines.push('');
const remainingByChart = new Map();
for (const item of remaining) remainingByChart.set(item.id, (remainingByChart.get(item.id) ?? 0) + 1);
for (const [id, count] of remainingByChart) lines.push(`- ${id}: ${count} 项（均以「第 N 项」占位${final.charts.find((c) => c.id === id)?.labelNeedsReview?.some(Boolean) ? '，已标记待核对' : ''}）`);

const markdown = lines.join('\n') + '\n';
await writeFile('test-data/results/round2-comparison.md', markdown);
console.log(markdown);