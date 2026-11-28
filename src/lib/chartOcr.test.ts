import { describe, expect, it } from 'vitest';
import { findDecimalDots, readLabeledBarsDetailed } from './chartOcr';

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

it('keeps inferred punctuation uncertain even when both digit models are certain', () => {
  const width = 120, height = 96;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const rect = (x: number, y: number, w: number, h: number, rgb: number[]) => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      data.set(rgb, 4 * ((y + dy) * width + x + dx));
    }
  };
  // Two labels: "111" and "11", each with a faint speck before the last 1.
  for (const [center, top, count] of [[32, 45, 3], [88, 56, 2]]) {
    rect(center - 10, top, 20, 80 - top, [46, 117, 182]);
    const start = center - Math.floor(((count - 1) * 6 + 2) / 2);
    for (let i = 0; i < count; i++) rect(start + i * 6, top - 16, 2, 10, [0, 0, 0]);
    rect(start + (count - 2) * 6 + 3, top - 7, 1, 1, [190, 190, 190]);
  }
  const model = { width: 4, height: 4, hidden: 1, w1: new Array(16).fill(0),
    b1: [0], w2: new Array(10).fill(0), b2: [0, 12, 0, 0, 0, 0, 0, 0, 0, 0] };
  const result = readLabeledBarsDetailed({ width, height, data } as ImageData, model, model);
  expect(result.error).toBeNull();
  expect(result.debug.items.map((item) => item.value)).toMatchObject([
    { text: '11.1', dotAmbiguous: true, dotCandidate: '111' },
    { text: '11', dotAmbiguous: true, dotCandidate: '1.1' },
  ]);
});
