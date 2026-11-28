export type LabelReviewReason = 'placeholder' | 'year-pattern' | 'low-score' | 'conflict' | 'model-disagreement';

export interface LabelReview {
  needsReview: boolean;
  reason: LabelReviewReason | null;
}

const PLACEHOLDER = /^第 \d+ 项$/;
const YEAR = /^(19|20)\d{2}$/;
export const LABEL_REVIEW_SCORE = 0.85;

export const isPlaceholderLabel = (label: string): boolean => PLACEHOLDER.test(label);

/**
 * Flag labels that need the user's eyes, without changing any string.
 * A year axis is only assumed when 4-digit years form a clear majority; this
 * keeps deliberately mixed numeric categories such as 1, 19, 220, 006 free of
 * false prompts. Labels may legitimately repeat, skip or be out of order, so
 * those are never flagged here.
 */
export function assessLabels(labels: string[], scores?: Array<number | null>): LabelReview[] {
  const numeric = labels.filter((label) => !PLACEHOLDER.test(label) && /^\d+$/.test(label));
  const yearLike = numeric.filter((label) => YEAR.test(label));
  const yearAxis = yearLike.length >= 2 && yearLike.length / Math.max(1, numeric.length) >= 0.6;
  return labels.map((label, index) => {
    if (PLACEHOLDER.test(label)) return { needsReview: true, reason: 'placeholder' };
    if (yearAxis && !YEAR.test(label)) return { needsReview: true, reason: 'year-pattern' };
    if (scores && (scores[index] ?? 1) < LABEL_REVIEW_SCORE) return { needsReview: true, reason: 'low-score' };
    return { needsReview: false, reason: null };
  });
}