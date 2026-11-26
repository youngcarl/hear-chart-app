// Compares round-3 baseline and final results on both development benchmarks.
// Usage: node scripts/compare-round3.mjs
import { readFile, writeFile } from 'node:fs/promises';

const read = async (file) => JSON.parse(await readFile(file, 'utf8'));
const sets = [
  {
    name: '29 张回归集',
    before: await read('test-data/results/round3-baseline.json'),
    after: await read('test-data/results/round3-final.json'),
  },
  {
    name: '第二轮独立集（14 张，12 张有标注）',
    before: await read('test-data/results/round3-independent-baseline.json'),
    after: await read('test-data/results/round3-independent-final.json'),
  },
];

const placeholder = (label) => label === undefined || /^第 \d+ 项$/.test(label);
const pct = (value) => value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`;

function summarize(report) {
  const totals = {
    images: 0, valueTotal: 0, valueCorrect: 0, valueWrong: 0, valueBlank: 0,
    valueFlagged: 0, valueWrongFlagged: 0, valueCorrectFlagged: 0, valueSilentWrong: 0,
    labelTotal: 0, labelCorrect: 0, labelWrong: 0, labelBlank: 0,
    labelFlagged: 0, labelWrongFlagged: 0, labelCorrectFlagged: 0, labelSilentWrong: 0,
    valueFull: 0, bothFull: 0, rejectTotal: 0, rejectCorrect: 0,
  };
  for (const chart of report.charts) {
    const values = chart.values ?? [];
    const expected = chart.expectedValues ?? [];
    const labels = chart.labels ?? [];
    const axis = chart.expectedAxis ?? [];
    if (chart.expect !== 'values') {
      totals.rejectTotal++;
      const allNull = values.length > 0 && values.every((value) => value === null);
      if (chart.barError || allNull || values.length === 0) totals.rejectCorrect++;
      continue;
    }
    totals.images++;
    let valueFull = values.length === expected.length;
    for (let i = 0; i < expected.length; i++) {
      totals.valueTotal++;
      const got = values[i];
      const flagged = Boolean(chart.valueNeedsReview?.[i]);
      if (flagged) totals.valueFlagged++;
      if (got === null || got === undefined) { totals.valueBlank++; valueFull = false; }
      else if (Math.abs(got - expected[i]) < 1e-9) {
        totals.valueCorrect++;
        if (flagged) totals.valueCorrectFlagged++;
      } else {
        totals.valueWrong++;
        valueFull = false;
        if (flagged) totals.valueWrongFlagged++;
        else totals.valueSilentWrong++;
      }
    }
    let labelFull = labels.length === axis.length;
    for (let i = 0; i < axis.length; i++) {
      totals.labelTotal++;
      const got = labels[i];
      const flagged = Boolean(chart.labelNeedsReview?.[i]);
      if (flagged) totals.labelFlagged++;
      if (placeholder(got)) { totals.labelBlank++; labelFull = false; }
      else if (got === axis[i]) {
        totals.labelCorrect++;
        if (flagged) totals.labelCorrectFlagged++;
      } else {
        totals.labelWrong++;
        labelFull = false;
        if (flagged) totals.labelWrongFlagged++;
        else totals.labelSilentWrong++;
      }
    }
    if (valueFull) totals.valueFull++;
    if (valueFull && labelFull) totals.bothFull++;
  }
  const valueFilled = totals.valueCorrect + totals.valueWrong;
  const labelRead = totals.labelCorrect + totals.labelWrong;
  const manual = totals.valueBlank + totals.valueFlagged + totals.valueSilentWrong +
    totals.labelFlagged + totals.labelSilentWrong;
  return {
    ...totals,
    valueCoverage: totals.valueTotal ? valueFilled / totals.valueTotal : null,
    labelCoverage: totals.labelTotal ? totals.labelCorrect / totals.labelTotal : null,
    valueReviewShare: valueFilled ? totals.valueFlagged / valueFilled : null,
    manualShare: totals.valueTotal + totals.labelTotal ? manual / (totals.valueTotal + totals.labelTotal) : null,
    manual,
  };
}

const lines = [];
lines.push('# 第三轮减少误读：两套开发基准前后对照');
lines.push('');
lines.push('同一批图片、答案和识别入口；基线为第二轮交接版本，本轮为含重训权重与待核对确认的版本。');
lines.push('');
for (const set of sets) {
  const before = summarize(set.before);
  const after = summarize(set.after);
  lines.push(`## ${set.name}`);
  lines.push('');
  lines.push('| 指标 | 基线 | 本轮 |');
  lines.push('| --- | --- | --- |');
  lines.push(`| 柱值 读对/读错/留空 | ${before.valueCorrect}/${before.valueWrong}/${before.valueBlank} | ${after.valueCorrect}/${after.valueWrong}/${after.valueBlank} |`);
  lines.push(`| 柱值 待核对（其中读对/读错） | ${before.valueFlagged}（无此机制） | ${after.valueFlagged}（${after.valueCorrectFlagged}/${after.valueWrongFlagged}） |`);
  lines.push(`| 横轴 读对/读错/占位 | ${before.labelCorrect}/${before.labelWrong}/${before.labelBlank} | ${after.labelCorrect}/${after.labelWrong}/${after.labelBlank} |`);
  lines.push(`| 横轴 待核对（其中读对/读错/占位） | ${before.labelFlagged}（${before.labelCorrectFlagged}/${before.labelWrongFlagged}/${before.labelBlank}） | ${after.labelFlagged}（${after.labelCorrectFlagged}/${after.labelWrongFlagged}/${after.labelBlank}） |`);
  lines.push(`| 没有提示却填错的柱值 / 横轴 | ${before.valueSilentWrong} / ${before.labelSilentWrong} | ${after.valueSilentWrong} / ${after.labelSilentWrong} |`);
  lines.push(`| 读对却被提示的柱值 / 横轴 | ${before.valueCorrectFlagged} / ${before.labelCorrectFlagged} | ${after.valueCorrectFlagged} / ${after.labelCorrectFlagged} |`);
  lines.push(`| 柱值全对图数 | ${before.valueFull}/${before.images} | ${after.valueFull}/${after.images} |`);
  lines.push(`| 柱值与横轴同时全对 | ${before.bothFull}/${before.images} | ${after.bothFull}/${after.images} |`);
  lines.push(`| 柱值覆盖率 / 横轴覆盖率 | ${pct(before.valueCoverage)} / ${pct(before.labelCoverage)} | ${pct(after.valueCoverage)} / ${pct(after.labelCoverage)} |`);
  lines.push(`| 实际需要人工处理的比例 | ${pct(before.manualShare)} | ${pct(after.manualShare)} |`);
  lines.push(`| 拒识 | ${before.rejectCorrect}/${before.rejectTotal} | ${after.rejectCorrect}/${after.rejectTotal} |`);
  lines.push('');
  lines.push(`基线与本轮的留空差值：柱值 ${after.valueBlank - before.valueBlank >= 0 ? '+' : ''}${after.valueBlank - before.valueBlank}，` +
    `横轴占位 ${after.labelBlank - before.labelBlank >= 0 ? '+' : ''}${after.labelBlank - before.labelBlank}；` +
    `待核对新增 ${after.valueFlagged + after.labelFlagged - before.valueFlagged - before.labelFlagged} 项，` +
    `其中读对却被提示 ${after.valueCorrectFlagged + after.labelCorrectFlagged} 项。`);
  lines.push('');
}

const knownValues = [
  ['small-codes', 0], ['small-codes', 3], ['small-codes', 7],
  ['tight-ten-bars', 0], ['tight-ten-bars', 3], ['tight-ten-bars', 6], ['tight-ten-bars', 8],
];
const knownLabels = [['small-codes', 1], ['small-codes', 7], ['tight-ten-bars', 7]];
const beforeAudit = sets[1].before;
const afterAudit = sets[1].after;
const find = (report, id) => report.charts.find((chart) => chart.id === id);
lines.push('## 7 个错柱值与 3 个错标签的逐项结果');
lines.push('');
lines.push('| 图 | 柱 | 项目 | 答案 | 基线 | 本轮 | 本轮待核对 |');
lines.push('| --- | --- | --- | --- | --- | --- | --- |');
for (const [id, bar] of knownValues) {
  const a = find(beforeAudit, id);
  const b = find(afterAudit, id);
  lines.push(`| ${id} | ${bar + 1} | 柱值 | ${a.expectedValues[bar]} | ${JSON.stringify(a.values[bar])} | ${JSON.stringify(b.values[bar])} | ${b.valueNeedsReview?.[bar] ? '是' : '否'} |`);
}
for (const [id, bar] of knownLabels) {
  const a = find(beforeAudit, id);
  const b = find(afterAudit, id);
  lines.push(`| ${id} | ${bar + 1} | 横轴 | ${a.expectedAxis[bar]} | ${JSON.stringify(a.labels[bar])} | ${JSON.stringify(b.labels[bar])} | ${b.labelNeedsReview?.[bar] ? '是' : '否'} |`);
}
lines.push('');
const thinBefore = find(beforeAudit, 'thin-thousands');
const thinAfter = find(afterAudit, 'thin-thousands');
lines.push(`thin-thousands：基线 ${JSON.stringify(thinBefore.values)}；本轮 ${JSON.stringify(thinAfter.values)}。`);
const mixedBefore = find(beforeAudit, 'large-mixed-width');
const mixedAfter = find(afterAudit, 'large-mixed-width');
lines.push(`large-mixed-width：基线标签 ${JSON.stringify(mixedBefore.labels)}（待核对 ${(mixedBefore.labelNeedsReview ?? []).filter(Boolean).length} 项）；` +
  `本轮标签 ${JSON.stringify(mixedAfter.labels)}（待核对 ${(mixedAfter.labelNeedsReview ?? []).filter(Boolean).length} 项）。`);
lines.push('');
lines.push('## 本轮仍有待核对的项目');
lines.push('');
for (const set of sets) {
  const after = summarize(set.after);
  lines.push(`- ${set.name}：柱值待核对 ${after.valueFlagged} 项（读对 ${after.valueCorrectFlagged}，读错 ${after.valueWrongFlagged}），` +
    `横轴待核对 ${after.labelFlagged} 项（读对 ${after.labelCorrectFlagged}，读错 ${after.labelWrongFlagged}，占位 ${after.labelBlank}）。`);
  const report = set.after;
  const flagged = [];
  for (const chart of report.charts) {
    if (chart.expect !== 'values') continue;
    (chart.valueNeedsReview ?? []).forEach((flag, i) => { if (flag) flagged.push(`${chart.id} 第 ${i + 1} 柱值 ${chart.values[i]}`); });
    (chart.labelNeedsReview ?? []).forEach((flag, i) => { if (flag && !placeholder(chart.labels[i])) flagged.push(`${chart.id} 第 ${i + 1} 标签 ${chart.labels[i]}`); });
  }
  const sample = flagged.slice(0, 8);
  lines.push(`  示例：${sample.length ? sample.join('；') : '无'}`);
}
lines.push('');
lines.push('原图见 `test-data/images/`。数值、标签和 thin-thousands 的窗口与字形裁剪见 `test-data/round3-evidence/crops/`。');

const markdown = lines.join('\n') + '\n';
await writeFile('test-data/results/round3-comparison.md', markdown);
console.log(markdown);
