type Point = { height: number; value: number; index: number }

/**
 * Review OCR labels on a single series of upright bars with a common baseline.
 * Heights are measured in pixels. Only return suspicion flags, never a value
 * inferred from a bar. Missing readings are already reviewed by the caller.
 */
export function flagInconsistentBarValues(
  heights: readonly number[],
  values: readonly (number | null)[],
): boolean[] {
  const flags = Array<boolean>(values.length).fill(false)
  if (heights.length !== values.length) return flags
  const points: Point[] = []
  values.forEach((value, index) => {
    const height = heights[index]
    if (value !== null && Number.isFinite(value) && Number.isFinite(height) && height >= 0) {
      points.push({ height, value, index })
    }
  })
  if (points.length < 5) return flags
  const measured = points.map(p => p.height)
  const heightRange = Math.max(...measured) - Math.min(...measured)
  if (heightRange < 18) return flags

  // Allow rounding, antialiasing and a few pixels of bar-edge uncertainty.
  const tolerance = Math.min(4, Math.max(2, heightRange * 0.012))
  const reviewMargin = Math.max(3 * tolerance, heightRange * 0.04)
  const required = Math.max(4, Math.ceil(0.75 * points.length))
  let bestCount = required - 1
  let supportedFlags: boolean[] | undefined

  // Every pair proposes a line with an unrestricted intercept (a cropped
  // or truncated axis need not start at zero). Count independent witnesses.
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    for (let j = i + 1; j < points.length; j++) {
      const b = points[j]
      if (a.value === b.value || Math.abs(a.height - b.height) < 12) continue
      const slope = (b.height - a.height) / (b.value - a.value)
      if (!Number.isFinite(slope) || slope <= 0) continue
      const errors = points.map(p => Math.abs((p.height - a.height) - slope * (p.value - a.value)))
      const support = points.filter((_, k) => errors[k] <= tolerance)
      if (support.length < required || support.length < bestCount) continue

      // Three separated levels must support the scale. Repeating just two
      // labels many times cannot independently establish linearity.
      const levels = support.map(p => p.height).sort((x, y) => x - y)
      const span = levels[levels.length - 1] - levels[0]
      if (span < Math.max(18, heightRange * 0.4)) continue
      const minSeparation = Math.max(2 * tolerance, span * 0.08)
      if (!levels.some(h => h - levels[0] >= minSeparation && levels[levels.length - 1] - h >= minSeparation)) continue

      const suspects = errors.map(e => e > reviewMargin)
      // If equally well-supported lines disagree, abstain for that bar.
      if (support.length === bestCount && supportedFlags) {
        supportedFlags = supportedFlags.map((flag, k) => flag && suspects[k])
      } else {
        bestCount = support.length
        supportedFlags = suspects
      }
    }
  }
  if (supportedFlags) points.forEach((p, k) => { flags[p.index] = supportedFlags![k] })
  return flags
}
