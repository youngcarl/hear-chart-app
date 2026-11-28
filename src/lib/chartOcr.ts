import type { LabelReviewReason } from './labels';

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface DigitModel {
  width: number;
  height: number;
  hidden: number;
  w1: number[];
  b1: number[];
  w2: number[];
  b2: number[];
}

export type ValueReviewReason = 'low-score' | 'conflict' | 'decimal-conflict' | 'decimal' | 'model-disagreement' | 'height-conflict';

export interface ExtractedBar {
  label: string;
  value: number | null;
  labelNeedsReview?: boolean;
  labelReviewReason?: LabelReviewReason | null;
  labelCandidate?: string | null;
  valueNeedsReview?: boolean;
  valueReviewReason?: ValueReviewReason | null;
  valueCandidate?: number | null;
}

export type TextFailure = 'band-missing' | 'band-too-tall' | 'band-too-far' |
  'too-many-glyphs' | 'off-center' | 'glyph-shape' | 'low-score' | 'format';

export interface GlyphDebug {
  left: number;
  right: number;
  top: number;
  bottom: number;
  kind: 'digit' | 'point';
  digit: number | null;
  score: number | null;
  verifierDigit?: number;
  verifierScore?: number;
}

export interface TextRead {
  text: string | null;
  reason: TextFailure | null;
  band: { top: number; bottom: number } | null;
  glyphs: GlyphDebug[];
  dotAmbiguous?: boolean;
  dotCandidate?: string | null;
}

export interface BarDebug {
  box: Box;
  valueWindow: Box;
  value: TextRead;
  categoryWindow: Box;
  category: TextRead;
}

export interface OcrDebug {
  bars: Box[] | null;
  barError: string | null;
  candidateCount: number;
  groupSizes: number[];
  items: BarDebug[];
}

export interface OcrRun {
  rows: ExtractedBar[];
  error: string | null;
  debug: OcrDebug;
}

const midpoint = (box: Box) => Math.round((box.left + box.right) / 2);
const INCOMPLETE_BARS = '发现可能遗漏的柱子或反向柱。请改用粘贴数据，确保每项都被保留。';
const AMBIGUOUS_DIRECTION = '柱子等高或接近等高，无法判断柱子方向。请改用粘贴数据。';
const NO_BARS = '没有找到可识别的一组柱子。请裁剪到一张浅底、纯色、单系列柱状图。';
// Ink is 255 - luminance. 107 isolates label strokes from light grid lines;
// faint anti-aliased edges just below it extend a glyph by up to one column.
const TEXT_INK = 107;
const SOFT_INK = 70;
const MIN_TEXT_HEIGHT = 7;
const MIN_DIGIT_SCORE = 0.8;

/** Locate solid colored rectangles using 4-connected components. */
function findBars({ width, height, data }: ImageData, debug?: OcrDebug): Box[] {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const offset = i * 4;
    const r = data[offset], g = data[offset + 1], b = data[offset + 2];
    mask[i] = Math.max(r, g, b) - Math.min(r, g, b) >= 30 ? 1 : 0;
  }

  const candidates: Box[] = [];
  const shortCandidates: Box[] = [];
  const queue = new Int32Array(mask.length);
  let size = 0;
  const visit = (pixel: number) => {
    if (!mask[pixel]) return;
    mask[pixel] = 0;
    queue[size++] = pixel;
  };

  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let left = width, right = 0, top = height, bottom = 0;
    size = 0;
    visit(i);
    for (let j = 0; j < size; j++) {
      const pixel = queue[j];
      const x = pixel % width, y = Math.floor(pixel / width);
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      if (x > 0) visit(pixel - 1);
      if (x + 1 < width) visit(pixel + 1);
      if (y > 0) visit(pixel - width);
      if (y + 1 < height) visit(pixel + width);
    }
    const w = right - left, h = bottom - top;
    if (w >= 9 && w <= width / 3 && size >= w * h * 0.85) {
      const box = { left, right, top, bottom };
      if (h >= 8) candidates.push(box);
      else shortCandidates.push(box);
    }
  }

  if (debug) debug.candidateCount = candidates.length;
  const groups: Box[][] = [];
  for (const box of candidates) {
    const group = groups.find(([first]) => Math.abs(first.bottom - box.bottom) <= 3);
    if (group) group.push(box);
    else groups.push([box]);
  }

  if (debug) debug.groupSizes = groups.map((group) => group.length);
  const aligned = groups.filter((group) => group.length >= 2);
  if (aligned.length !== 1 || aligned[0].length > 24) throw new Error(NO_BARS);
  const bars = aligned[0].sort((a, b) => a.left - b.left);
  // An equal-length subset of downward bars can look like an upward chart.
  // If both ends align, neither end proves which is the zero baseline.
  if (Math.max(...bars.map((bar) => bar.top)) - Math.min(...bars.map((bar) => bar.top)) <= 3) {
    throw new Error(AMBIGUOUS_DIRECTION);
  }
  const widths = bars.map((bar) => bar.right - bar.left);
  if (Math.max(...widths) > Math.min(...widths) * 1.35 ||
      bars.some((bar, i) => i > 0 && bar.left <= bars[i - 1].right)) {
    throw new Error(NO_BARS);
  }

  // Stacked and multi-series plots can share a baseline. Require a common solid fill.
  const colorAt = (x: number, y: number) => (y * width + x) * 4;
  const reference = colorAt(midpoint(bars[0]), Math.floor((bars[0].top + bars[0].bottom) / 2));
  for (const bar of bars) {
    for (const fraction of [0.2, 0.5, 0.8]) {
      const offset = colorAt(midpoint(bar), Math.floor(bar.top + (bar.bottom - bar.top) * fraction));
      if ([0, 1, 2].some((c) => Math.abs(data[offset + c] - data[reference + c]) > 30)) {
        throw new Error('检测到多种柱形填色。请上传单系列、同色的柱状图。');
      }
    }
  }
  // A compatible rectangle touching the baseline may be a very short
  // positive bar or a negative bar. Do not return a positive-only subset.
  const baseline = bars[0].bottom;
  const medianWidth = widths.sort((a, b) => a - b)[Math.floor(widths.length / 2)];
  const looksOmitted = (box: Box, short: boolean) => {
    const boxWidth = box.right - box.left;
    if (boxWidth < medianWidth * 0.8 || boxWidth > medianWidth * 1.25 ||
        bars.some((bar) => box.left < bar.right && box.right > bar.left)) return false;
    return Math.abs(box.top - baseline) <= 3 || (short && Math.abs(box.bottom - baseline) <= 3);
  };
  if (candidates.some((box) => !bars.includes(box) && looksOmitted(box, false)) ||
      shortCandidates.some((box) => looksOmitted(box, true))) {
    throw new Error(INCOMPLETE_BARS);
  }
  return bars;
}

function digitScore(inkAt: (x: number, y: number) => number, box: Box, model: DigitModel): { digit: number; score: number } {
  const width = box.right - box.left, height = box.bottom - box.top;
  const scale = Math.min((model.width - 2) / width, (model.height - 2) / height);
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const left = Math.floor((model.width - w) / 2), top = Math.floor((model.height - h) / 2);
  const hidden = model.b1.slice();
  let peakInk = 1;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) peakInk = Math.max(peakInk, inkAt(x, y));
  }
  for (let y = 0; y < h; y++) {
    const sourceY = box.top + Math.min(height - 1, Math.floor((y + 0.5) * height / h));
    for (let x = 0; x < w; x++) {
      const sourceX = box.left + Math.min(width - 1, Math.floor((x + 0.5) * width / w));
      const ink = inkAt(sourceX, sourceY) / peakInk;
      const index = ((y + top) * model.width + x + left) * model.hidden;
      for (let k = 0; k < model.hidden; k++) hidden[k] += ink * model.w1[index + k];
    }
  }
  const logits = model.b2.slice();
  for (let k = 0; k < model.hidden; k++) {
    const active = Math.max(0, hidden[k]);
    for (let d = 0; d < 10; d++) logits[d] += active * model.w2[k * 10 + d];
  }
  const max = Math.max(...logits);
  const score = 1 / logits.reduce((sum, logit) => sum + Math.exp(logit - max), 0);
  return { digit: logits.indexOf(max), score };
}

function runs(from: number, to: number, occupied: (position: number) => boolean): [number, number][] {
  const result: [number, number][] = [];
  let start = from;
  for (let i = from; i <= to; i++) {
    if (i !== to && occupied(i)) continue;
    if (start < i) result.push([start, i]);
    start = i + 1;
  }
  return result;
}

export interface DotEvidence {
  index: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Find a faint decimal point that fell below the normal glyph threshold: a
 * small blob sitting on the baseline inside a gap between two digits, with the
 * gap ink concentrated at the bottom. Requires normal-size digits and at least
 * a two-pixel gap so integer gaps and tiny 0.6x labels are not given a dot.
 */
export function findDecimalDots(
  boxes: Box[],
  band: { top: number; bottom: number },
  inkAt: (x: number, y: number) => number,
): DotEvidence[] {
  if (boxes.length < 2 || band.bottom - band.top < 8) return [];
  const heights = boxes.map((box) => box.bottom - box.top).sort((a, b) => a - b);
  if (heights[Math.floor(heights.length / 2)] < 8) return [];
  const dots: DotEvidence[] = [];
  for (let i = 0; i < boxes.length - 1; i++) {
    const left = boxes[i].right, right = boxes[i + 1].left;
    if (right - left < 2) continue;
    let bottomMax = 0, bottomSum = 0, total = 0, strongColumns = 0, strongLeft = -1, strongRight = -1;
    for (let x = left; x < right; x++) {
      let columnBottom = 0;
      for (let y = band.top; y < band.bottom; y++) {
        const ink = inkAt(x, y);
        total += ink;
        if (y >= band.bottom - 2) {
          bottomSum += ink;
          columnBottom = Math.max(columnBottom, ink);
        }
      }
      if (columnBottom >= 60) {
        strongColumns++;
        if (strongLeft < 0) strongLeft = x;
        strongRight = x + 1;
      }
      bottomMax = Math.max(bottomMax, columnBottom);
    }
    if (total <= 0 || bottomMax < 60 || bottomSum < total * 0.5 || strongColumns < 1 || strongColumns > 2) continue;
    let top = band.bottom, bottom = band.top;
    for (let y = Math.max(band.top, band.bottom - 3); y < band.bottom; y++) {
      for (let x = left; x < right; x++) {
        if (inkAt(x, y) < 40) continue;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    }
    dots.push({
      index: i,
      left: strongLeft,
      right: strongRight,
      top: top < bottom ? top : band.bottom - 2,
      bottom: bottom > top ? bottom : band.bottom,
    });
  }
  return dots;
}

function readTextBand(ink: Uint8Array, stride: number, window: Box, center: number, model: DigitModel, above: boolean, verifier?: DigitModel): TextRead {
  const fail = (reason: TextFailure, band: { top: number; bottom: number } | null = null, glyphs: GlyphDebug[] = []): TextRead =>
    ({ text: null, reason, band, glyphs });
  const gridRows = new Set<number>();
  for (let y = window.top; y < window.bottom; y++) {
    let occupied = 0;
    for (let x = window.left; x < window.right; x++) {
      if (ink[y * stride + x] >= TEXT_INK) occupied++;
    }
    if (occupied >= (window.right - window.left) * 0.8) gridRows.add(y);
  }
  // Grid lines may pass through digits, as in Excel. Keep the darker label ink.
  const inkAt = (x: number, y: number) => {
    const pixel = ink[y * stride + x];
    return gridRows.has(y) && pixel < 180 ? 0 : pixel;
  };
  const dark = (x: number, y: number) => inkAt(x, y) >= TEXT_INK;
  const bands = runs(window.top, window.bottom, (y) => {
    for (let x = window.left; x < window.right; x++) if (dark(x, y)) return true;
    return false;
  });
  if (above) bands.reverse();
  // Inspect the first text-height band nearest to the top of the bar or the baseline.
  const band = bands.find(([top, bottom]) => bottom - top >= MIN_TEXT_HEIGHT);
  if (!band) return fail('band-missing');
  const [top, bottom] = band;
  const bandBox = { top, bottom };
  const height = bottom - top;
  if (height > 42) return fail('band-too-tall', bandBox);
  if ((above ? window.bottom - bottom : top - window.top) > 32) return fail('band-too-far', bandBox);

  const glyphRuns = runs(window.left, window.right, (x) => {
    for (let y = top; y < bottom; y++) if (dark(x, y)) return true;
    return false;
  });
  if (!glyphRuns.length || glyphRuns.length > 10) return fail('too-many-glyphs', bandBox);

  // Small labels often lose thin curves at the hard threshold: grow each run by
  // one column when the neighbouring column still carries faint label ink.
  const columnSoft = (x: number) => {
    for (let y = top; y < bottom; y++) if (inkAt(x, y) >= SOFT_INK) return true;
    return false;
  };
  const extended: [number, number][] = glyphRuns.map(([left, right]) => [left, right]);
  for (let i = 0; i < extended.length; i++) {
    const lo = i > 0 ? glyphRuns[i - 1][1] + 1 : window.left;
    const hi = i + 1 < glyphRuns.length ? glyphRuns[i + 1][0] - 1 : window.right - 1;
    let [left, right] = extended[i];
    if (left - 1 >= lo && columnSoft(left - 1)) left--;
    if (right <= hi && columnSoft(right)) right++;
    extended[i] = [left, right];
  }

  const start = extended[0][0], end = extended[extended.length - 1][1];
  if (Math.abs((start + end) / 2 - center) > Math.max(9, (window.right - window.left) * 0.15)) return fail('off-center', bandBox);

  type GlyphBox = Box & { runIndex?: number };
  const toBox = ([left, right]: [number, number], runIndex?: number): GlyphBox | null => {
    let glyphTop = bottom, glyphBottom = top;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        if (inkAt(x, y) < SOFT_INK) continue;
        glyphTop = Math.min(glyphTop, y);
        glyphBottom = Math.max(glyphBottom, y + 1);
      }
    }
    return glyphBottom > glyphTop ? { left, right, top: glyphTop, bottom: glyphBottom, runIndex } : null;
  };
  const boxes: GlyphBox[] = [];
  for (let i = 0; i < extended.length; i++) {
    const box = toBox(extended[i], i);
    if (!box) return fail('glyph-shape', bandBox);
    boxes.push(box);
  }

  const heights = boxes.map((box) => box.bottom - box.top).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)];
  // Two touching runs of very different heights are a sliced glyph, not two
  // digits; leave the whole label blank instead of guessing.
  for (let i = 1; i < extended.length; i++) {
    if (extended[i][0] > extended[i - 1][1]) continue;
    const first = boxes[i - 1].bottom - boxes[i - 1].top;
    const second = boxes[i].bottom - boxes[i].top;
    if (Math.min(first, second) >= medianHeight * 0.5 && Math.min(first, second) < Math.max(first, second) * 0.65) {
      return fail('glyph-shape', bandBox);
    }
  }
  const softBox = (left: number, right: number, from: number, to: number) => {
    let glyphTop = to, glyphBottom = from;
    for (let y = from; y < to; y++) {
      for (let x = left; x < right; x++) {
        if (inkAt(x, y) < SOFT_INK) continue;
        glyphTop = Math.min(glyphTop, y);
        glyphBottom = Math.max(glyphBottom, y + 1);
      }
    }
    return glyphBottom > glyphTop ? { left, right, top: glyphTop, bottom: glyphBottom } : null;
  };
  // Neighbouring digits sometimes arrive as one wide run ("02", "14"). Split at
  // an empty column only when both halves still classify as digits; a split that
  // does not hold up is left alone so the label can be flagged for review.
  const splitMerged = (box: { left: number; right: number; top: number; bottom: number }) => {
    const glyphHeight = box.bottom - box.top;
    if (box.right - box.left <= glyphHeight * 1.15 || box.right - box.left < 8) return null;
    const from = Math.max(top, box.top - 1), to = Math.min(bottom, box.bottom + 1);
    let best: { score: number; parts: { left: number; right: number; top: number; bottom: number }[] } | null = null;
    for (let x = box.left + 3; x <= box.right - 3; x++) {
      let darkCount = 0, softCount = 0, topSoft = false, bottomSoft = false;
      const third = (to - from) / 3;
      for (let y = from; y < to; y++) {
        if (dark(x, y)) darkCount++;
        if (inkAt(x, y) < SOFT_INK) continue;
        softCount++;
        if (y < from + third) topSoft = true;
        if (y >= to - third) bottomSoft = true;
      }
      if (darkCount > 1) continue;
      // A true digit gap has at most faint edge pixels; closed glyphs (0, 8)
      // carry a fuller stroke down their centre column.
      if (softCount > 3 || (softCount > 2 && topSoft && bottomSoft)) continue;
      const hasInk = (fromX: number, toX: number) => {
        for (let y = from; y < to; y++) for (let xx = fromX; xx < toX; xx++) if (dark(xx, y)) return true;
        return false;
      };
      if (!hasInk(Math.max(box.left, x - 2), x) || !hasInk(x + 1, Math.min(box.right, x + 3))) continue;
      const left = softBox(box.left, x, from, to);
      const right = softBox(x, box.right, from, to);
      if (!left || !right) continue;
      const leftHeight = left.bottom - left.top, rightHeight = right.bottom - right.top;
      if (leftHeight < medianHeight * 0.5 || rightHeight < medianHeight * 0.5) continue;
      if (left.right - left.left > leftHeight * 1.2 + 1 || right.right - right.left > rightHeight * 1.2 + 1) continue;
      const leftDigit = digitScore(inkAt, left, model);
      const rightDigit = digitScore(inkAt, right, model);
      const score = Math.min(leftDigit.score, rightDigit.score);
      if (score < 0.5) continue;
      if (!best || score > best.score) best = { score, parts: [left, right] };
    }
    return best?.parts ?? null;
  };
  const finalBoxes: GlyphBox[] = [];
  for (const box of boxes) {
    const parts = splitMerged(box);
    if (parts) finalBoxes.push(...parts);
    else finalBoxes.push(box);
  }

  const readBoxes = (list: GlyphBox[]): { result: TextRead; bad: GlyphBox | null } => {
    if (!list.length) return { result: fail('glyph-shape', bandBox), bad: null };
    const sortedHeights = list.map((box) => box.bottom - box.top).sort((a, b) => a - b);
    const median = sortedHeights[Math.floor(sortedHeights.length / 2)];
    const digitBottoms = list
      .filter((box) => box.bottom - box.top >= median * 0.5)
      .map((box) => box.bottom)
      .sort((a, b) => a - b);
    const baseline = digitBottoms.length ? digitBottoms[Math.floor(digitBottoms.length / 2)] : bottom;

    const glyphDebug: GlyphDebug[] = [];
    let text = '';
    for (const box of list) {
      const glyphHeight = box.bottom - box.top, glyphWidth = box.right - box.left;
      if (glyphHeight <= median * 0.45 && glyphWidth <= median * 0.55 &&
          Math.abs(box.bottom - baseline) <= Math.max(2, median * 0.5)) {
        text += '.';
        glyphDebug.push({ ...box, kind: 'point', digit: null, score: null });
        continue;
      }
      if (glyphHeight < median * 0.5 || glyphWidth > glyphHeight * 1.28 + 1 || glyphHeight > median * 1.6) {
        glyphDebug.push({ ...box, kind: 'digit', digit: null, score: null });
        return { result: fail('glyph-shape', bandBox, glyphDebug), bad: box };
      }
      const { digit, score } = digitScore(inkAt, box, model);
      const check = verifier ? digitScore(inkAt, box, verifier) : null;
      glyphDebug.push({
        ...box, kind: 'digit', digit, score,
        ...(check && { verifierDigit: check.digit, verifierScore: check.score }),
      });
      if (score < MIN_DIGIT_SCORE) return { result: fail('low-score', bandBox, glyphDebug), bad: box };
      text += String(digit);
    }
    if (!/^\d+(?:\.\d+)?$/.test(text)) return { result: fail('format', bandBox, glyphDebug), bad: null };
    let finalText = text;
    let dotAmbiguous = false;
    let dotCandidate: string | null = null;
    if (above && /^\d+$/.test(text)) {
      const dots = findDecimalDots(list, bandBox, inkAt);
      if (dots.length === 1) {
        const dotted = `${text.slice(0, dots[0].index + 1)}.${text.slice(dots[0].index + 1)}`;
        glyphDebug.push({
          left: dots[0].left,
          right: dots[0].right,
          top: dots[0].top,
          bottom: dots[0].bottom,
          kind: 'point',
          digit: null,
          score: null,
        });
        // Faint ink may be a decimal or blur between integer glyphs. This is
        // inferred geometry, even when both classifiers agree on every digit.
        dotAmbiguous = true;
        if (text.length >= 3) {
          finalText = dotted;
          dotCandidate = text;
        } else dotCandidate = dotted;
      } else if (dots.length > 1) {
        dotAmbiguous = true;
      }
    }
    return {
      result: { text: finalText, reason: null, band: bandBox, glyphs: glyphDebug, dotAmbiguous, dotCandidate },
      bad: null,
    };
  };

  return readBoxes(finalBoxes).result;
}

export function readLabeledBarsDetailed(image: ImageData, model: DigitModel, verifier?: DigitModel): OcrRun {
  const debug: OcrDebug = { bars: null, barError: null, candidateCount: 0, groupSizes: [], items: [] };
  let bars: Box[];
  try {
    bars = findBars(image, debug);
  } catch (err) {
    debug.barError = err instanceof Error ? err.message : String(err);
    return { rows: [], error: debug.barError, debug };
  }
  debug.bars = bars;
  const { width, height, data } = image;
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i++) {
    const offset = i * 4;
    ink[i] = 255 - Math.round(data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114);
  }
  const baseline = Math.max(...bars.map((bar) => bar.bottom));
  const rows = bars.map((bar, index) => {
    const center = midpoint(bar);
    const halfWidth = Math.max(24, Math.round((bar.right - bar.left) * 0.8));
    const previous = bars[index - 1], next = bars[index + 1];
    const left = Math.max(0, center - halfWidth, previous ? Math.floor((midpoint(previous) + center) / 2) : 0);
    const right = Math.min(width, center + halfWidth, next ? Math.floor((midpoint(next) + center) / 2) : width);
    const valueWindow = { left, right, top: Math.max(0, bar.top - 52), bottom: bar.top - 1 };
    const value = readTextBand(ink, width, valueWindow, center, model, true, verifier);
    const categoryWindow = { left, right, top: baseline + 3, bottom: Math.min(height, baseline + 50) };
    const category = readTextBand(ink, width, categoryWindow, center, model, false, verifier);
    debug.items.push({ box: bar, valueWindow, value, categoryWindow, category });
    return { label: category.text ?? `第 ${index + 1} 项`, value: value.text === null ? null : Number(value.text) };
  });
  const error = rows.every((row) => row.value === null)
    ? '柱子上方没有读到清楚的数值。请使用每根柱子都标有数字的原始截图。'
    : null;
  return { rows, error, debug };
}

export function readLabeledBars(image: ImageData, model: DigitModel): ExtractedBar[] {
  const run = readLabeledBarsDetailed(image, model);
  if (run.error) throw new Error(run.error);
  return run.rows;
}
