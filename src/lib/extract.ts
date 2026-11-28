import { readLabeledBarsDetailed, type ExtractedBar, type OcrRun, type TextRead, type ValueReviewReason } from './chartOcr';
import { assessLabels, isPlaceholderLabel } from './labels';
import { compareValueReadings } from './valueConflict';
import { flagInconsistentBarValues } from './barValueReview';

export const IMAGE_TYPES = 'image/png,image/jpeg,image/webp';
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1800;
const VALUE_REVIEW_SCORE = 0.9;
const VERIFIER_REVIEW_SCORE = 0.8;

function minDigitScore(read?: TextRead | null): number | null {
  const scores = (read?.glyphs ?? [])
    .filter((glyph) => glyph.kind === 'digit' && typeof glyph.score === 'number')
    .map((glyph) => glyph.score as number);
  return scores.length ? Math.min(...scores) : null;
}

function verifyText(read?: TextRead): { disagrees: boolean; uncertain: boolean; candidate: string | null } {
  if (!read?.text) return { disagrees: false, uncertain: false, candidate: null };
  const digits = read.glyphs.filter((glyph) => glyph.kind === 'digit');
  const disagrees = digits.some((glyph) => glyph.verifierDigit !== undefined && glyph.digit !== glyph.verifierDigit);
  const lowScore = digits.some((glyph) => (glyph.verifierScore ?? 1) < VERIFIER_REVIEW_SCORE);
  // Both classifiers see the same segmentation. A very wide crop can be
  // merged or clipped even when both models are confident in the same digit.
  const wide = digits.some((glyph) => glyph.right - glyph.left > (glyph.bottom - glyph.top) * 1.2);
  const uncertain = lowScore || wide;
  if (!disagrees || uncertain) return { disagrees, uncertain, candidate: null };
  let i = 0;
  const candidate = read.text.replace(/\d/g, () => String(digits[i++].verifierDigit));
  return { disagrees, uncertain, candidate };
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

/** Retry small images at up to 2x, preserving the native readings and bar layout. */
export async function recognizeBitmap(bitmap: ImageBitmap): Promise<BitmapOcrResult> {
  const [{ default: model }, { default: verifier }] = await Promise.all([
    import('../data/chart-digit-model-finetuned.json'),
    import('../data/chart-digit-model.json'),
  ]);
  const scale = fitImageScale(bitmap.width, bitmap.height);
  const firstImage = render(bitmap, scale);
  let started = performance.now();
  const firstRun = readLabeledBarsDetailed(firstImage, model, verifier);
  let run = firstRun;
  let ms = performance.now() - started;
  let retried = false;
  let secondRun: OcrRun | null = null;

  const nulls = run.rows.filter((row) => row.value === null).length;
  const placeholders = run.rows.filter((row) => isPlaceholderLabel(row.label)).length;
  const allValuesNull = nulls === run.rows.length;
  const retryScale = Math.min(2, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  if (!run.debug.barError && run.rows.length && retryScale > 1.2 && (nulls > 0 || placeholders > 0)) {
    const retry = render(bitmap, retryScale);
    started = performance.now();
    const second = readLabeledBarsDetailed(retry, model, verifier);
    ms += performance.now() - started;
    // Matching counts alone cannot identify the same bars after a resize.
    const firstBars = firstRun.debug.bars ?? [], retryBars = second.debug.bars ?? [];
    const scaleRatio = retryScale / scale;
    const sameBars = firstBars.length === retryBars.length && firstBars.every((box, i) =>
      (['left', 'right', 'top', 'bottom'] as const).every((edge) =>
        Math.abs(box[edge] - retryBars[i][edge] / scaleRatio) <= 3));
    // A completely illegible native pass needs repeated evidence above separate
    // bars. An isolated legend or stray title must not turn it into a dataset.
    const supportedOnRetry = second.rows.filter((row, i) => {
      const read = second.debug.items[i]?.value;
      const check = verifyText(read);
      return row.value !== null && !check.disagrees && !check.uncertain &&
        (minDigitScore(read) ?? 0) >= VALUE_REVIEW_SCORE;
    }).length;
    if (!second.debug.barError && second.rows.length > 0 && (!sameBars || second.rows.length !== run.rows.length)) {
      const error = '两次识别的柱数或位置不一致，请改用粘贴数据以免漏项。';
      run = { rows: [], error, debug: { ...run.debug, barError: error } };
    } else if (!second.debug.barError && second.rows.length === run.rows.length && sameBars &&
        (!allValuesNull || supportedOnRetry >= Math.max(2, Math.ceil(run.rows.length / 2)))) {
      secondRun = second;
      const rows = run.rows.map((row, i) => {
        const candidate = second.rows[i];
        const value = row.value ?? candidate.value;
        const label = isPlaceholderLabel(row.label) && !isPlaceholderLabel(candidate.label)
          ? candidate.label
          : row.label;
        return { ...row, label, value };
      });
      const items = run.debug.items.map((item, i) => {
        const tookValue = run.rows[i].value === null && rows[i].value !== null;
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
  const valueReviews: Array<{ needsReview: boolean; reason: ValueReviewReason | null; candidate: number | null }> = [];
  const labelCandidates: Array<string | null> = [];
  const labelModelDisagreements: boolean[] = [];
  const labelScaleConflicts: boolean[] = [];
  const heightFlags = flagInconsistentBarValues(
    (firstRun.debug.bars ?? []).map((box) => box.bottom - box.top),
    run.rows.map((row) => row.value),
  );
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
    const valueCheck = verifyText(valueRead);
    const comparison = compareValueReadings(
      { value: firstValue, text: firstItem?.value?.text ?? null },
      { value: secondValue, text: secondItem?.value?.text ?? null },
    );
    const lowScore = valueCheck.uncertain || (valueScore !== null && valueScore < VALUE_REVIEW_SCORE)
      || (allValuesNull && valueFromRetry);
    const dotAmbiguous = Boolean(valueRead?.dotAmbiguous);
    const dotCandidate = valueRead?.dotCandidate ? Number(valueRead.dotCandidate) : null;
    valueReviews.push({
      needsReview: row.value !== null && (comparison.conflict || valueCheck.disagrees || dotAmbiguous || lowScore || heightFlags[i]),
      reason: row.value === null
        ? null
        : comparison.reason ?? (valueCheck.disagrees ? 'model-disagreement' : dotAmbiguous ? 'decimal'
          : heightFlags[i] ? 'height-conflict' : lowScore ? 'low-score' : null),
      candidate: row.value === null
        ? null
        : comparison.conflict ? comparison.candidate
          : valueCheck.candidate !== null ? Number(valueCheck.candidate)
            : dotAmbiguous && Number.isFinite(dotCandidate) ? dotCandidate : null,
    });

    const firstLabel = firstRow?.label ?? '';
    const labelFromRetry = isPlaceholderLabel(firstLabel) && !isPlaceholderLabel(row.label);
    const labelRead = (labelFromRetry ? secondItem : firstItem)?.category;
    const labelCheck = verifyText(labelRead);
    labelScores.push(labelCheck.uncertain || (allValuesNull && labelFromRetry) ? 0 : minDigitScore(labelRead));
    const labelConflict = Boolean(secondRun && firstRow && secondRow &&
      !isPlaceholderLabel(firstLabel) && !isPlaceholderLabel(secondRow.label) && firstLabel !== secondRow.label);
    labelScaleConflicts.push(labelConflict);
    labelModelDisagreements.push(labelCheck.disagrees);
    labelCandidates.push(labelConflict ? secondRow!.label : labelCheck.candidate);
  });
  const reviews = assessLabels(run.rows.map((row) => row.label), labelScores);
  run = {
    ...run,
    rows: run.rows.map((row, i) => {
      const review = reviews[i];
      const value = valueReviews[i];
      const labelConflict = labelScaleConflicts[i];
      const labelModelDisagreement = labelModelDisagreements[i];
      return {
        ...row,
        labelNeedsReview: review.needsReview || labelConflict || labelModelDisagreement,
        labelReviewReason: labelConflict ? 'conflict' : labelModelDisagreement ? 'model-disagreement' : review.reason,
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
