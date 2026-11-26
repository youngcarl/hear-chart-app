// Renders the web-chart fixtures with the locally installed Chrome.
// Run: node scripts/generate-web-fixtures.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { webCharts } from './chart-fixtures.mjs';

const outDir = path.resolve('test-data/charts');
await mkdir(outDir, { recursive: true });

function render(config) {
  const margins = config.margins ?? { left: 66, right: 24, top: 62, bottom: 54 };
  const plotWidth = config.width - margins.left - margins.right;
  const plotHeight = config.height - margins.top - margins.bottom;
  const baseline = margins.top + plotHeight;
  const count = config.years.length;
  const slot = plotWidth / count;
  const series = config.series ?? [{ color: config.barColor ?? '#2e75b6', values: config.values }];
  const showLabels = config.labels !== false;
  const parts = [];

  parts.push(`<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; background: #fff; }
    .chart { position: relative; overflow: hidden; background: #fff; color: #404040; }
    .title { position: absolute; left: 0; right: 0; top: 16px; text-align: center; color: #404040; font-weight: 400; }
    .grid { position: absolute; border-top: 1px solid #e2e2e2; }
    .axis { position: absolute; border-top: 1px solid #b7b7b7; }
    .tick { position: absolute; transform: translate(-100%, -50%); color: #595959; text-align: right; white-space: nowrap; }
    .bar { position: absolute; }
    .value { position: absolute; transform: translate(-50%, -100%); color: #262626; white-space: nowrap; }
    .cat { position: absolute; transform: translateX(-50%); color: #404040; white-space: nowrap; }
  </style></head><body>`);
  parts.push(`<div class="chart" style="width:${config.width}px;height:${config.height}px;font-family:'${config.font}'">`);
  if (config.title) parts.push(`<div class="title" style="font-size:20px">${config.title}</div>`);

  for (let tick = 0; tick <= config.yMax; tick += config.step) {
    const top = baseline - (tick / config.yMax) * plotHeight;
    parts.push(`<div class="grid" style="left:${margins.left}px;top:${top}px;width:${plotWidth}px"></div>`);
    parts.push(`<div class="tick" style="left:${margins.left - 8}px;top:${top}px;font-size:${config.axisSize}px">${tick}</div>`);
  }
  parts.push(`<div class="axis" style="left:${margins.left}px;top:${baseline}px;width:${plotWidth}px"></div>`);

  for (let i = 0; i < count; i++) {
    const center = margins.left + slot * i + slot / 2;
    const groupWidth = config.series
      ? config.barWidth * series.length + 6 * (series.length - 1)
      : config.barWidth;
    series.forEach((entry, s) => {
      const x = center - groupWidth / 2 + (config.series ? s * (config.barWidth + 6) : 0);
      const value = entry.values[i];
      const top = baseline - (value / config.yMax) * plotHeight;
      parts.push(`<div class="bar" style="left:${x}px;top:${top}px;width:${config.barWidth}px;height:${baseline - top}px;background:${entry.color}"></div>`);
      if (showLabels && entry.labels !== false) {
        parts.push(`<div class="value" style="left:${x + config.barWidth / 2}px;top:${top - 4}px;font-size:${config.labelSize}px">${value}</div>`);
      }
    });
    parts.push(`<div class="cat" style="left:${center}px;top:${baseline + 10}px;font-size:${config.axisSize}px">${config.years[i]}</div>`);
  }

  parts.push('</div></body></html>');
  return parts.join('');
}

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });

for (const config of webCharts) {
  await page.setViewportSize({ width: config.width, height: config.height });
  await page.setContent(render(config), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const file = path.join(outDir, `${config.id}.png`);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: config.width, height: config.height } });
  console.log('wrote', file);
}

await browser.close();