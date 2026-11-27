export type ValueConflictReason = 'decimal-conflict' | 'conflict';

export interface ValueReading {
  value: number | null;
  text: string | null;
}

export interface ValueComparison {
  conflict: boolean;
  reason: ValueConflictReason | null;
  candidate: number | null;
}

const digitKey = (value: number): string => String(value).replace('.', '').replace(/^0+/, '');
const dotAt = (text: string | null): number => text ? text.indexOf('.') : -1;

/**
 * Compare the native and upscaled readings using the text that preserves the
 * decimal point. When the native reading carries the dot and the upscale lost
 * it (65.25 → 6525), the native evidence wins and no conflict is raised.
 * When the native is the integer and the upscale reads a dot (6525 → 65.25),
 * or the two dots sit at different positions (1.23 → 12.3), the readings are
 * a decimal conflict and the upscale value becomes the review candidate.
 */
export function compareValueReadings(native: ValueReading, retry: ValueReading): ValueComparison {
  if (native.value === null || retry.value === null) {
    return { conflict: false, reason: null, candidate: null };
  }
  if (Math.abs(native.value - retry.value) < 1e-9) {
    return { conflict: false, reason: null, candidate: null };
  }
  const sameDigits = digitKey(native.value) === digitKey(retry.value);
  const nativeDot = dotAt(native.text);
  const retryDot = dotAt(retry.text);
  if (sameDigits && nativeDot >= 0 && retryDot < 0) {
    return { conflict: false, reason: null, candidate: null };
  }
  const dotMismatch = sameDigits && (
    (nativeDot >= 0) !== (retryDot >= 0) ||
    (nativeDot >= 0 && retryDot >= 0 && nativeDot !== retryDot)
  );
  return {
    conflict: true,
    reason: dotMismatch ? 'decimal-conflict' : 'conflict',
    candidate: retry.value,
  };
}