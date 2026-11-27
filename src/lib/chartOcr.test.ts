import { describe, expect, it } from 'vitest';
import { findDecimalDots } from './chartOcr';

const box = (left: number, right: number, top = 0, bottom = 10) => ({ left, right, top, bottom });
const band = { top: 0, bottom: 10 };

/** Gap x5-9; a 1- or 2-column blob on the last two rows. */
const gapInk = (dotColumns: number[], otherInk = 5) => (x: number, y: number) => {
  if (dotColumns.includes(x) && y >= 8) return 100;
  if (x >= 5 && x <= 8) return y < 8 ? otherInk : 0;
  return 0;
};

describe('findDecimalDots', () => {
  it('finds a faint one-column decimal point on the baseline', () => {
    const dots = findDecimalDots([box(0, 5), box(9, 14)], band, gapInk([6]));
    expect(dots).toHaveLength(1);
    expect(dots[0].index).toBe(0);
    expect(dots[0].top).toBe(8);
    expect(dots[0].bottom).toBe(10);
  });

  it('accepts a two-column point produced by 2x upscaling', () => {
    expect(findDecimalDots([box(0, 5), box(9, 14)], band, gapInk([6, 7]))).toHaveLength(1);
  });

  it('rejects a three-column blob', () => {
    expect(findDecimalDots([box(0, 5), box(9, 14)], band, gapInk([5, 6, 7]))).toHaveLength(0);
  });

  it('ignores integer gaps with distributed ink', () => {
    expect(findDecimalDots([box(0, 5), box(9, 14)], band, gapInk([], 20))).toHaveLength(0);
  });

  it('ignores gaps narrower than two pixels', () => {
    const ink = (x: number, y: number) => x === 5 && y >= 8 ? 100 : 0;
    expect(findDecimalDots([box(0, 5), box(6, 11)], band, ink)).toHaveLength(0);
  });

  it('ignores very small labels', () => {
    expect(findDecimalDots([box(0, 5, 0, 6), box(9, 14, 0, 6)], { top: 0, bottom: 6 }, gapInk([6]))).toHaveLength(0);
  });

  it('reports multiple candidates so the caller can mark them ambiguous', () => {
    const ink = (x: number, y: number) => {
      if ((x === 6 || x === 15) && y >= 8) return 100;
      if ((x >= 5 && x <= 8) || (x >= 14 && x <= 15)) return y < 8 ? 5 : 0;
      return 0;
    };
    expect(findDecimalDots([box(0, 5), box(9, 14), box(16, 21)], band, ink)).toHaveLength(2);
  });
});