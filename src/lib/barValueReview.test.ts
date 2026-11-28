import { describe, expect, it } from 'vitest'
import { flagInconsistentBarValues as flag } from './barValueReview'

const none = (n: number) => Array<boolean>(n).fill(false)

describe('height and OCR value review', () => {
  it('flags a tenfold misread on a truncated scale regardless of OCR confidence or order', () => {
    const heights = [140, 100, 180, 120, 160]
    const values = Object.freeze([5, 1, 90, 3, 7])
    expect(flag(heights, values)).toEqual([false, false, true, false, false])
  })

  it('accepts a correct linear series with a free intercept, rounding and decimals', () => {
    expect(flag([23, 47, 76, 99, 125, 152], [21, 21.5, 22, 22.5, 23, 23.5])).toEqual(none(6))
  })

  it('can identify two independent outliers when six other readings agree', () => {
    expect(flag([10, 20, 30, 40, 50, 60, 70, 80], [1, 2, 30, 4, 5, 6, 17, 8]))
      .toEqual([false, false, true, false, false, false, true, false])
  })

  it('ignores unavailable readings without coercing them to zero', () => {
    expect(flag([10, 20, 30, 40, 50, 60, NaN], [1, null, 3, 4, 5, 61, 0]))
      .toEqual([false, false, false, false, false, true, false])
  })

  it('abstains with too little evidence or mismatched arrays', () => {
    expect(flag([10, 20, 30, 40], [1, 2, 3, 40])).toEqual(none(4))
    expect(flag([10, 20, 30, 40, 50], [1, 2, null, 4, 50])).toEqual(none(5))
    expect(flag([10, 20], [1, 2, 3, 4, 5])).toEqual(none(5))
  })

  it('abstains for near-equal heights, two repeated levels, or a reversed scale', () => {
    expect(flag([99, 100, 101, 102, 103], [1, 2, 3, 40, 5])).toEqual(none(5))
    expect(flag([20, 20, 60, 60, 85], [1, 1, 2, 2, 80])).toEqual(none(5))
    expect(flag([10, 20, 30, 40, 50], [5, 4, 3, 2, 99])).toEqual(none(5))
  })

  it('abstains when a nonlinear chart has no strong linear majority', () => {
    expect(flag([20, 40, 80, 160, 320, 640, 1280], [1, 2, 3, 4, 5, 6, 7])).toEqual(none(7))
  })
})
