// Single source of truth for the full-image OCR benchmark.
// scripts/generate-web-fixtures.mjs renders `webCharts` with Chromium.
// scripts/generate-excel-fixtures.ps1 renders the `excelCharts` bases with Excel.
// scripts/make_chart_variants.py derives JPEG/rescaled/blurred variants.
// scripts/write-chart-manifest.mjs writes test-data/charts.json + variant jobs.

export const regressionCharts = [
  {
    id: 'regression-campus-5bars',
    file: 'public/labeled-bar-example.png',
    group: 'regression-existing',
    split: 'regression',
    source: 'provided-fixture',
    generator: 'shipped example image (public/labeled-bar-example.png)',
    axis: ['2021', '2022', '2023', '2024', '2025'],
    values: [18, 24.5, 32, 16.8, 25],
    expect: 'values',
    notes: 'Excel-style blue bars on light background, value labels above bars, light gridlines.',
  },
  {
    id: 'regression-excel-grid-5bars',
    file: 'e2e/fixtures/excel-column-with-grid.png',
    group: 'regression-existing',
    split: 'regression',
    source: 'provided-fixture',
    generator: 'shipped e2e fixture (e2e/fixtures/excel-column-with-grid.png)',
    axis: ['2019', '2020', '2021', '2022', '2023'],
    values: [37, 54.5, 62, 48.25, 73],
    expect: 'values',
    notes: 'Excel column chart, teal bars, darker horizontal gridlines crossing the value-label band.',
  },
];

const jpeg = (quality) => ({ kind: 'jpeg', quality, suffix: `-q${quality}`, ext: 'jpg' });
const scale = (factor) => ({ kind: 'scale', factor, suffix: `-${factor}x`, ext: 'png' });

export const excelCharts = [
  {
    id: 'excel-dev-a',
    split: 'dev',
    source: 'excel-2016-com',
    years: ['2016', '2017', '2018', '2019', '2020'],
    values: [12, 27.5, 34, 19.25, 41],
    expect: 'values',
    generator: 'scripts/generate-excel-fixtures.ps1 New-ColumnChart excel-dev-a (Excel 16.0 COM, Calibri, data labels outside end, major unit 10)',
    notes: 'Real Excel export, 900x520 chart at 2x DPI, 5 bars, 1-2 decimal labels, light gridlines.',
    variants: [jpeg(70), scale(0.6)],
  },
  {
    id: 'excel-dev-c-dense',
    split: 'dev',
    source: 'excel-2016-com',
    years: ['2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021'],
    values: [14, 19.5, 26, 21.25, 30, 35.5, 32, 41.25, 46.5, 43],
    expect: 'values',
    generator: 'scripts/generate-excel-fixtures.ps1 New-ColumnChart excel-dev-c-dense (Excel 16.0 COM, 9pt labels, major unit 5)',
    notes: 'Real Excel export, 10 dense bars, 9pt value labels, gridlines every 5 crossing several labels.',
    variants: [jpeg(75)],
  },
  {
    id: 'excel-held-b',
    split: 'heldout',
    source: 'excel-2016-com',
    years: ['2018', '2019', '2020', '2021', '2022', '2023'],
    values: [46.5, 52, 61.25, 38, 44.75, 70],
    expect: 'values',
    generator: 'scripts/generate-excel-fixtures.ps1 New-ColumnChart excel-held-b (Excel 16.0 COM, 11pt labels, gap width 60)',
    notes: 'Held-out real Excel export, 6 wider bars, decimals, gridlines every 10.',
    variants: [jpeg(70), scale(0.65)],
  },
];

export const webCharts = [
  {
    id: 'web-dense-12',
    split: 'dev',
    title: 'Regional totals',
    years: ['2010', '2011', '2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021'],
    values: [18, 22.5, 31, 27.75, 35, 42.5, 38, 47.25, 52, 45.5, 58, 63.75],
    yMax: 70,
    step: 10,
    font: 'Arial',
    labelSize: 12,
    axisSize: 13,
    barWidth: 30,
    width: 1040,
    height: 560,
    expect: 'values',
    notes: 'Dense 12-bar web chart, 1-2 decimal labels, gridlines every 10 crossing several labels.',
    variants: [jpeg(70), scale(0.6)],
  },
  {
    id: 'web-yahei-8',
    split: 'dev',
    title: 'Annual output',
    years: ['2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022'],
    values: [105, 98.5, 142, 88.25, 121, 133.5, 96, 110.75],
    yMax: 160,
    step: 20,
    font: 'Microsoft YaHei',
    labelSize: 15,
    axisSize: 14,
    barWidth: 52,
    width: 980,
    height: 560,
    expect: 'values',
    notes: '8 bars, Microsoft YaHei 15px labels, three-digit values with decimals.',
    variants: [scale(0.7)],
  },
  {
    id: 'web-arial-small-6',
    split: 'dev',
    title: 'Revenue',
    years: ['2016', '2017', '2018', '2019', '2020', '2021'],
    values: [1024, 987, 1150.5, 890, 1268.25, 1105],
    yMax: 1400,
    step: 200,
    font: 'Arial',
    labelSize: 11,
    axisSize: 12,
    barWidth: 80,
    width: 900,
    height: 520,
    expect: 'values',
    notes: 'Small 11px Arial labels, four-digit values with decimals, 6 bars.',
    variants: [jpeg(80)],
  },
  {
    id: 'web-narrow-16',
    split: 'dev',
    title: 'Weekly counts',
    years: ['2008', '2009', '2010', '2011', '2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023'],
    values: [12, 15, 9, 18, 22, 17, 25, 20, 28, 24, 31, 27, 35, 30, 38, 33],
    yMax: 40,
    step: 5,
    font: 'Arial',
    labelSize: 10,
    axisSize: 11,
    barWidth: 18,
    width: 1080,
    height: 560,
    expect: 'values',
    notes: '16 narrow 18px bars, 10px labels, gridlines every 5.',
    variants: [scale(0.6)],
  },
  {
    id: 'web-nolabel-5',
    split: 'dev',
    title: 'Rainfall',
    years: ['2021', '2022', '2023', '2024', '2025'],
    values: [18, 24.5, 32, 16.8, 25],
    yMax: 40,
    step: 10,
    font: 'Arial',
    labelSize: 12,
    axisSize: 13,
    barWidth: 64,
    width: 900,
    height: 520,
    labels: false,
    expect: 'reject',
    notes: 'No value labels: the app must reject or leave every value blank.',
  },
  {
    id: 'web-multi-6',
    split: 'dev',
    title: 'Two series',
    years: ['2019', '2020', '2021', '2022', '2023', '2024'],
    series: [
      { color: '#2e75b6', values: [22, 31, 27, 35, 30, 38] },
      { color: '#ed7d31', values: [16, 25, 20, 29, 24, 31] },
    ],
    yMax: 40,
    step: 10,
    font: 'Arial',
    labelSize: 11,
    axisSize: 12,
    barWidth: 26,
    width: 960,
    height: 540,
    expect: 'reject',
    notes: 'Two colored series: must be rejected as unsupported multi-series.',
  },
  {
    id: 'web-georgia-9',
    split: 'heldout',
    title: 'Scores',
    years: ['2013', '2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021'],
    values: [23.5, 31, 28.75, 40, 36.5, 45, 42.25, 51, 48.5],
    yMax: 60,
    step: 10,
    font: 'Georgia',
    labelSize: 15,
    axisSize: 14,
    barWidth: 44,
    width: 1000,
    height: 560,
    expect: 'values',
    notes: 'Held-out font: Georgia 15px with old-style figures, 9 bars.',
    variants: [scale(0.8)],
  },
  {
    id: 'web-calibri-7',
    split: 'heldout',
    title: 'Usage',
    years: ['2017', '2018', '2019', '2020', '2021', '2022', '2023'],
    values: [64.5, 58.25, 71, 66.75, 49.5, 55, 60.25],
    yMax: 80,
    step: 10,
    font: 'Calibri',
    labelSize: 13,
    axisSize: 13,
    barWidth: 58,
    width: 960,
    height: 540,
    expect: 'values',
    notes: 'Held-out template: Calibri 13px, 7 bars, mixed one/two decimals.',
    variants: [jpeg(75)],
  },
  {
    id: 'web-blurry-5',
    split: 'heldout',
    title: 'Rainfall',
    years: ['2018', '2019', '2020', '2021', '2022'],
    values: [26, 33.5, 45, 39.25, 52],
    yMax: 60,
    step: 10,
    font: 'Arial',
    labelSize: 14,
    axisSize: 13,
    barWidth: 70,
    width: 900,
    height: 520,
    expect: 'values',
    notes: 'Base image for a heavy blur/compression variant.',
    variants: [{ kind: 'blur', factor: 0.45, quality: 12, suffix: '-heavy', ext: 'jpg', expect: 'blank' }],
  },
  {
    id: 'web-nolabel-held-6',
    split: 'heldout',
    title: 'Visitors',
    years: ['2014', '2015', '2016', '2017', '2018', '2019'],
    values: [14, 19, 26, 22, 31, 28],
    yMax: 40,
    step: 10,
    font: 'Arial',
    labelSize: 11,
    axisSize: 12,
    barWidth: 50,
    width: 900,
    height: 520,
    labels: false,
    expect: 'reject',
    notes: 'Held-out no-label chart: must reject or leave blank.',
  },
  {
    id: 'web-multi-held-5',
    split: 'heldout',
    title: 'Two series',
    years: ['2020', '2021', '2022', '2023', '2024'],
    series: [
      { color: '#2e75b6', values: [12, 18, 15, 22, 19] },
      { color: '#ed7d31', values: [8, 14, 10, 17, 13] },
    ],
    yMax: 25,
    step: 5,
    font: 'Arial',
    labelSize: 12,
    axisSize: 12,
    barWidth: 30,
    width: 900,
    height: 520,
    expect: 'reject',
    notes: 'Held-out two-series chart: must be rejected.',
  },
];

const baseFile = (id) => `test-data/charts/${id}.png`;
const variantFile = (id, variant) => `test-data/charts/${id}${variant.suffix}.${variant.ext}`;

function describeVariant(variant) {
  if (variant.kind === 'jpeg') return `JPEG quality ${variant.quality}`;
  if (variant.kind === 'scale') return `rescaled to ${variant.factor}x with bicubic sampling`;
  return `rescaled to ${variant.factor}x, JPEG quality ${variant.quality}`;
}

function expand(base) {
  const fields = {
    group: base.id,
    split: base.split,
    source: base.source,
    axis: base.years ?? base.axis,
    values: base.values ?? null,
  };
  const entries = [{
    id: base.id,
    file: baseFile(base.id),
    ...fields,
    generator: base.generator,
    expect: base.expect ?? 'values',
    notes: base.notes,
  }];
  for (const variant of base.variants ?? []) {
    entries.push({
      id: `${base.id}${variant.suffix}`,
      file: variantFile(base.id, variant),
      ...fields,
      generator: `${base.generator}; scripts/make_chart_variants.py (${describeVariant(variant)})`,
      expect: variant.expect ?? base.expect ?? 'values',
      notes: `${base.notes} Variant: ${describeVariant(variant)}.`,
    });
  }
  return entries;
}

export function manifestCharts() {
  return [
    ...regressionCharts,
    ...excelCharts.flatMap((chart) => expand({
      ...chart,
      source: chart.source,
      generator: chart.generator,
    })),
    ...webCharts.flatMap((chart) => expand({
      ...chart,
      source: 'web-chromium',
      generator: `scripts/generate-web-fixtures.mjs#${chart.id} (Chromium via Chrome channel, ${chart.font} ${chart.labelSize}px labels, ${chart.width}x${chart.height})`,
    })),
  ];
}

export function variantJobs() {
  const jobs = [];
  for (const chart of [...excelCharts, ...webCharts]) {
    for (const variant of chart.variants ?? []) {
      jobs.push({
        src: baseFile(chart.id),
        out: variantFile(chart.id, variant),
        kind: variant.kind,
        factor: variant.factor,
        quality: variant.quality,
      });
    }
  }
  return jobs;
}