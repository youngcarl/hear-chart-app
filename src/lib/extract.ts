import { readLabeledBarsDetailed, type ExtractedBar, type OcrRun, type TextRead } from './chartOcr';
import { assessLabels, isPlaceholderLabel } from './labels';
import { compareValueReadings } from './valueConflict';

export const IMAGE_TYPES = 'image/png,image/jpeg,image/webp';
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1800;
const VALUE_REVIEW_SCORE = 0.9;

function minDigitScore(read?: TextRead | null): number | null {
  const scores = (read?.glyphs ?? [])
    .filter((glyph) => glyph.kind === 'digit' && typeof glyph.score === 'number')
    .map((glyph) => glyph.score as number);
  return scores.length ? Math.min(...scores) : null;
}

/** Cap huge screenshots; the OCR runs at native resolution otherwise. */
export function fitImageScale(width: number, height: number): number {
  return Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height));
}

export interface BitmapOcrResult {
  run: OcrRun;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  scale: number;
  retried: boolean;
  ms: number;
}

function render(bitmap: ImageBitmap, scale: number): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('这个浏览器无法读取图片。');
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Read a bitmap, then retry once at up to 2x when only some labels were read.
 * Small screenshots often lose thin strokes; the retry fills the null values
 * only, so values that already read at native scale stay untouched.
 */
export async function recognizeBitmap(bitmap: ImageBitmap): Promise<BitmapOcrResult> {
  const { default: model } = await import('../data/chart-digit-model.json');
  const scale = fitImageScale(bitmap.width, bitmap.height);
  const firstImage = render(bitmap, scale);
  let started = performance.now();
  const firstRun = readLabeledBarsDetailed(firstImage, model);
  let run = firstRun;
  let ms = performance.now() - started;
  let retried = false;
  let secondRun: OcrRun | null = null;

  const nulls = run.rows.filter((row) => row.value === null).length;
  const placeholders = run.rows.filter((row) => isPlaceholderLabel(row.label)).length;
  const allValuesNull = nulls === run.rows.length;
  const retryScale = Math.min(2, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  if (!run.debug.barError && run.rows.length && retryScale > 1.2 &&
      ((nulls > 0 && !allValuesNull) || placeholders > 0)) {
    const retry = render(bitmap, retryScale);
    started = performance.now();
    const second = readLabeledBarsDetailed(retry, model);
    ms += performance.now() - started;
    if (!second.debug.barError && second.rows.length === run.rows.length) {
      secondRun = second;
      const rows = run.rows.map((row, i) => {
        const candidate = second.rows[i];
        const value = row.value === null && !allValuesNull ? candidate.value : row.value;
        const label = isPlaceholderLabel(row.label) && !isPlaceholderLabel(candidate.label)
          ? candidate.label
          : row.label;
        return { ...row, label, value };
      });
      const items = run.debug.items.map((item, i) => {
        const tookValue = run.rows[i].value === null && !allValuesNull;
        const tookLabel = isPlaceholderLabel(run.rows[i].label) && !isPlaceholderLabel(second.rows[i].label);
        return tookValue || tookLabel ? (second.debug.items[i] ?? item) : item;
      });
      run = {
        rows,
        error: rows.every((row) => row.value === null) ? run.error : null,
        debug: { ...run.debug, items },
      };
      retried = true;
    }
  }

  const labelScores: Array<number | null> = [];
  const valueReviews: Array<{ needsReview: boolean; reason: 'low-score' | 'conflict' | 'decimal-conflict' | 'decimal' | null; candidate: number | null }> = [];
  const labelCandidates: Array<string | null> = [];
  run.rows.forEach((row, i) => {
    const firstRow = firstRun.rows[i];
    const secondRow = secondRun?.rows[i] ?? null;
    const firstItem = firstRun.debug.items[i];
    const secondItem = secondRun?.debug.items[i];
    const firstValue = firstRow?.value ?? null;
    const secondValue = secondRow?.value ?? null;
    const valueFromRetry = firstValue === null && row.value !== null;
    const valueRead = (valueFromRetry ? secondItem : firstItem)?.value;
    const valueScore = minDigitScore(valueRead);
    const comparison = compareValueReadings(
      { value: firstValue, text: firstItem?.value?.text ?? null },
      { value: secondValue, text: secondItem?.value?.text ?? null },
    );
    const lowScore = valueScore !== null && valueScore < VALUE_REVIEW_SCORE;
    const dotAmbiguous = Boolean(valueRead?.dotAmbiguous);
    const dotCandidate = valueRead?.dotCandidate ? Number(valueRead.dotCandidate) : null;
    valueReviews.push({
      needsReview: row.value !== null && (comparison.conflict || dotAmbiguous || lowScore),
      reason: row.value === null
        ? null
        : comparison.reason ?? (dotAmbiguous ? 'decimal' : (lowScore ? 'low-score' : null)),
      candidate: row.value === null
        ? null
        : comparison.conflict ? comparison.candidate
          : dotAmbiguous && Number.isFinite(dotCandidate) ? dotCandidate : null,
    });

    const firstLabel = firstRow?.label ?? '';
    const labelFromRetry = isPlaceholderLabel(firstLabel) && !isPlaceholderLabel(row.label);
    labelScores.push(minDigitScore((labelFromRetry ? secondItem : firstItem)?.category));
    const labelConflict = Boolean(secondRun && firstRow && secondRow &&
      !isPlaceholderLabel(firstLabel) && !isPlaceholderLabel(secondRow.label) && firstLabel !== secondRow.label);
    labelCandidates.push(labelConflict ? secondRow!.label : null);
  });
  const reviews = assessLabels(run.rows.map((row) => row.label), labelScores);
  run = {
    ...run,
    rows: run.rows.map((row, i) => {
      const review = reviews[i];
      const value = valueReviews[i];
      const labelConflict = labelCandidates[i] !== null;
      return {
        ...row,
        labelNeedsReview: review.needsReview || labelConflict,
        labelReviewReason: labelConflict ? 'conflict' : review.reason,
        labelCandidate: labelCandidates[i],
        valueNeedsReview: value.needsReview,
        valueReviewReason: value.reason,
        valueCandidate: value.candidate,
      };
    }),
  };

  return {
    run,
    width: firstImage.width,
    height: firstImage.height,
    sourceWidth: bitmap.width,
    sourceHeight: bitmap.height,
    scale,
    retried,
    ms,
  };
}

export async function extractFromImage(file: File): Promise<ExtractedBar[]> {
  if (!IMAGE_TYPES.split(',').includes(file.type) || file.size === 0 || file.size > MAX_FILE_BYTES) {
    throw new Error('请选择 8 MB 以内的 PNG、JPEG 或 WebP 截图。');
  }

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('这张图片无法打开，请重新保存截图后再试。');
  });
  try {
    const { run } = await recognizeBitmap(bitmap);
    if (run.error) throw new Error(run.error);
    return run.rows;
  } finally {
    bitmap.close();
  }
}
