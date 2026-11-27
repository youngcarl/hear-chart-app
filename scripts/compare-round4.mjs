// Compares round-4 baselines/final for the official and fine-tuned weights.
// Usage: node scripts/compare-round4.mjs
import { readFile, writeFile } from 'node:fs/promises';

const read = async (file) => JSON.parse(await readFile(file, 'utf8'));
const chartsOf = async (file) => (await read(file)).charts;
const concat = async (a, b) => [...(await chartsOf(a)), ...(await chartsOf(b))];
const sets = {
  official: {
    dev: {
      base: await chartsOf('round4-audit/results/round3-dev.json'),
      final: await chartsOf('test-data/results/round4-official-dev.json'),
    },
    blind: {
      base: await chartsOf('round4-audit/results/round3-blind.json'),
      final: await chartsOf('test-data/results/round4-official-blind.json'),
    },
    old: {
      base: await concat('test-data/results/round3-final.json', 'test-data/results/round3-independent-final.json'),
      final: await concat('test-data/results/round4-official-29.json', 'test-data/results/round4-official-14.json'),
    },
  },
  candidate: {
    dev: {
      base: await chartsOf('test-data/results/round4-candidate-baseline-dev.json'),
      final: await chartsOf('test-data/results/round4-candidate-dev.json'),
    },
    blind: {
      base: await chartsOf('round4-audit/results/round4-warm-blind.json'),
      final: await chartsOf('test-data/results/round4-candidate-blind.json'),
    },
    old: {
      base: await concat('test-data/results/round4-candidate-baseline-29.json', 'test-data/results/round4-candidate-baseline-14.json'),
      final: await concat('test-data/results/round4-candidate-29.json', 'test-data/results/round4-candidate-14.json'),
    },
  },
};

const placeholder = (label) => label === undefined ||
  (typeof label === 'string' && label.startsWith('第') && label.endsWith('项'));
const pct = (value) => value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`;

function summarize(charts) {
  const t = {
    images: 0, valueTotal: 0, valueCorrect: 0, valueWrong: 0, valueBlank: 0,
    valueFlagged: 0, valueWrongFlagged: 0, valueCorrectFlagged: 0, valueSilentWrong: 0,
    labelTotal: 0, labelCorrect: 0, labelWrong: 0, labelBlank: 0,
    labelFlagged: 0, labelWrongFlagged: 0, labelCorrectFlagged: 0, labelSilentWrong: 0,
    valueFull: 0, bothFull: 0, rejectTotal: 0, rejectCorrect: 0,
  };
  for (const chart of charts) {
    const values = chart.values ?? [];
    const expected = chart.expectedValues ?? [];
    const labels = chart.labels ?? [];
    const axis = chart.expectedAxis ?? [];
    if (chart.expect !== 'values') {
      t.rejectTotal++;
      const allNull = values.length > 0 && values.every((value) => value === null);
      if (chart.barError || allNull || values.length === 0) t.rejectCorrect++;
      continue;
    }
    t.images++;
    let valueFull = values.length === expected.length;
    for (let i = 0; i < expected.length; i++) {
      t.valueTotal++;
      const got = values[i];
      const flagged = Boolean(chart.valueNeedsReview?.[i]);
      if (flagged) t.valueFlagged++;
      if (got === null || got === undefined) { t.valueBlank++; valueFull = false; }
      else if (Math.abs(got - expected[i]) < 1e-9) {
        t.valueCorrect++;
        if (flagged) t.valueCorrectFlagged++;
      } else {
        t.valueWrong++;
        valueFull = false;
        if (flagged) t.valueWrongFlagged++;
        else t.valueSilentWrong++;
      }
    }
    let labelFull = labels.length === axis.length;
    for (let i = 0; i < axis.length; i++) {
      t.labelTotal++;
      const got = labels[i];
      const flagged = Boolean(chart.labelNeedsReview?.[i]);
      if (flagged) t.labelFlagged++;
      if (placeholder(got)) { t.labelBlank++; labelFull = false; }
      else if (got === axis[i]) {
        t.labelCorrect++;
        if (flagged) t.labelCorrectFlagged++;
      } else {
        t.labelWrong++;
        labelFull = false;
        if (flagged) t.labelWrongFlagged++;
        else t.labelSilentWrong++;
      }
    }
    if (valueFull) t.valueFull++;
    if (valueFull && labelFull) t.bothFull++;
  }
  const valueFilled = t.valueCorrect + t.valueWrong;
  const manual = t.valueBlank + t.valueFlagged + t.valueSilentWrong + t.labelFlagged + t.labelSilentWrong;
  return {
    ...t,
    coverage: t.valueTotal ? valueFilled / t.valueTotal : null,
    labelCoverage: t.labelTotal ? t.labelCorrect / t.labelTotal : null,
    manual,
    manualShare: t.valueTotal + t.labelTotal ? manual / (t.valueTotal + t.labelTotal) : null,
  };
}

const lines = [];
lines.push('# 第四轮小数点修复：两版权重前后对照');
lines.push('');
lines.push('同一批图、同一套识别入口；基线为第三轮代码，本轮为小数点修复代码。官方权重为第三轮模型，候选为交接包微调权重。');
lines.push('');
for (const [modelName, model] of Object.entries(sets)) {
  for (const [setName, pair] of Object.entries(model)) {
    const before = summarize(pair.base);
    const after = summarize(pair.final);
    lines.push(`## ${modelName === 'official' ? '官方第三轮权重' : '微调候选权重'} · ${setName === 'dev' ? '新开发集 12 张' : setName === 'blind' ? '新留出集 12 张' : '旧 43 张'}`);
    lines.push('');
    lines.push('| 指标 | 基线 | 本轮 |');
    lines.push('| --- | --- | --- |');
    lines.push(`| 柱值 读对/读错/留空 | ${before.valueCorrect}/${before.valueWrong}/${before.valueBlank} | ${after.valueCorrect}/${after.valueWrong}/${after.valueBlank} |`);
    lines.push(`| 柱值 待核对（读对/读错） | ${before.valueFlagged}（${before.valueCorrectFlagged}/${before.valueWrongFlagged}） | ${after.valueFlagged}（${after.valueCorrectFlagged}/${after.valueWrongFlagged}） |`);
    lines.push(`| 横轴 读对/读错/占位 | ${before.labelCorrect}/${before.labelWrong}/${before.labelBlank} | ${after.labelCorrect}/${after.labelWrong}/${after.labelBlank} |`);
    lines.push(`| 横轴 待核对（读对/读错/占位） | ${before.labelFlagged}（${before.labelCorrectFlagged}/${before.labelWrongFlagged}/${before.labelBlank}） | ${after.labelFlagged}（${after.labelCorrectFlagged}/${after.labelWrongFlagged}/${after.labelBlank}） |`);
    lines.push(`| 没有提示却填错（柱值/横轴） | ${before.valueSilentWrong}/${before.labelSilentWrong} | ${after.valueSilentWrong}/${after.labelSilentWrong} |`);
    lines.push(`| 读对却被提示（柱值/横轴） | ${before.valueCorrectFlagged}/${before.labelCorrectFlagged} | ${after.valueCorrectFlagged}/${after.labelCorrectFlagged} |`);
    lines.push(`| 柱值全对图数 | ${before.valueFull}/${before.images} | ${after.valueFull}/${after.images} |`);
    lines.push(`| 柱值与横轴同时全对 | ${before.bothFull}/${before.images} | ${after.bothFull}/${after.images} |`);
    lines.push(`| 柱值覆盖率 / 横轴覆盖率 | ${pct(before.coverage)} / ${pct(before.labelCoverage)} | ${pct(after.coverage)} / ${pct(after.labelCoverage)} |`);
    lines.push(`| 实际需要人工处理的比例 | ${pct(before.manualShare)} | ${pct(after.manualShare)} |`);
    lines.push(`| 拒识 | ${before.rejectCorrect}/${before.rejectTotal} | ${after.rejectCorrect}/${after.rejectTotal} |`);
    lines.push('');
    lines.push(`留空差值：柱值 ${after.valueBlank - before.valueBlank >= 0 ? '+' : ''}${after.valueBlank - before.valueBlank}，横轴占位 ${after.labelBlank - before.labelBlank >= 0 ? '+' : ''}${after.labelBlank - before.labelBlank}。`);
    lines.push('');
  }
}

const find = (charts, id) => charts.find((chart) => chart.id === id);
const cases = [['dev-04', 1, 65.25], ['dev-10', 1, 43.25], ['dev-12', 2, 70.5]];
lines.push('## 三个小数点案例');
lines.push('');
lines.push('| 图/柱 | 答案 | 官方基线 | 官方本轮 | 候选基线 | 候选本轮 |');
lines.push('| --- | --- | --- | --- | --- | --- |');
for (const [id, bar, expected] of cases) {
  const row = [id, bar + 1, expected];
  for (const modelName of ['official', 'candidate']) {
    for (const stage of ['base', 'final']) {
      const chart = find(sets[modelName].dev[stage], id);
      row.push(`${JSON.stringify(chart.values[bar])}${chart.valueNeedsReview?.[bar] ? '（待核对）' : ''}`);
    }
  }
  lines.push(`| ${row[0]} 第 ${row[1]} 柱 | ${row[2]} | ${row[3]} | ${row[4]} | ${row[5]} | ${row[6]} |`);
}
lines.push('');
const oldWarm = find(sets.candidate.old.base, 'web-narrow-16');
const oldWarmFinal = find(sets.candidate.old.final, 'web-narrow-16');
const oldOfficial = find(sets.official.old.final, 'web-narrow-16');
lines.push(`旧图 web-narrow-16 第 1 项横轴：官方本轮 ${JSON.stringify(oldOfficial.labels[0])}（待核对 ${Boolean(oldOfficial.labelNeedsReview?.[0])}）；` +
  `候选基线 ${JSON.stringify(oldWarm.labels[0])}（待核对 ${Boolean(oldWarm.labelNeedsReview?.[0])}）；` +
  `候选本轮 ${JSON.stringify(oldWarmFinal.labels[0])}（待核对 ${Boolean(oldWarmFinal.labelNeedsReview?.[0])}）。`);
const small = find(sets.official.old.final, 'excel-dev-a-0.6x');
lines.push(`整数用例 excel-dev-a-0.6x 第 1 柱：值 ${small.values[0]}，待核对 ${Boolean(small.valueNeedsReview?.[0])}，` +
  `原因 ${small.valueReviewReasons?.[0] ?? '无'}，候选 ${small.valueCandidates?.[0] ?? '无'}（未自动加点）。`);
lines.push('');
lines.push('## 本轮仍没有提示的柱值/横轴错误');
lines.push('');
for (const [modelName, model] of Object.entries(sets)) {
  const summary = summarize(model.dev.final);
  lines.push(`- ${modelName === 'official' ? '官方' : '候选'}新留出集：柱值静默错 ${summary.valueSilentWrong}，横轴静默错 ${summary.labelSilentWrong}。`);
  const silent = [];
  for (const chart of model.dev.final) {
    if (chart.expect !== 'values') continue;
    (chart.values ?? []).forEach((value, i) => {
      const expected = chart.expectedValues?.[i];
      if (value !== null && expected !== undefined && Math.abs(value - expected) > 1e-9 && !chart.valueNeedsReview?.[i]) {
        silent.push(`${chart.id} 第 ${i + 1} 柱 ${value}（答案 ${expected}）`);
      }
    });
    (chart.labels ?? []).forEach((value, i) => {
      const expected = chart.expectedAxis?.[i];
      if (expected !== undefined && !placeholder(value) && value !== expected && !chart.labelNeedsReview?.[i]) {
        silent.push(`${chart.id} 第 ${i + 1} 标签 ${value}（答案 ${expected}）`);
      }
    });
  }
  lines.push(`  示例：${silent.length ? silent.join('；') : '无'}`);
}
lines.push('');
lines.push('字符与窗口裁剪：`round4-audit/evidence/`（三个丢点案例的原窗口、间隙和字形）；原图在 `round4-audit/images/`。');

const markdown = lines.join('\n') + '\n';
await writeFile('test-data/results/round4-comparison.md', markdown);
console.log(markdown);