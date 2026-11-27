import { describe, expect, it } from 'vitest';
import { compareValueReadings } from './valueConflict';

const reading = (value: number | null, text: string | null) => ({ value, text });

describe('compareValueReadings', () => {
  it('prompts when the native integer and the upscale read a decimal', () => {
    expect(compareValueReadings(reading(6525, '6525'), reading(65.25, '65.25'))).toEqual({
      conflict: true,
      reason: 'decimal-conflict',
      candidate: 65.25,
    });
  });

  it('prompts when the two dots are at different positions', () => {
    expect(compareValueReadings(reading(1.23, '1.23'), reading(12.3, '12.3'))).toEqual({
      conflict: true,
      reason: 'decimal-conflict',
      candidate: 12.3,
    });
  });

  it('keeps the native decimal when the upscale lost its dot', () => {
    expect(compareValueReadings(reading(65.25, '65.25'), reading(6525, '6525'))).toEqual({
      conflict: false,
      reason: null,
      candidate: null,
    });
  });

  it('does nothing when both readings agree', () => {
    expect(compareValueReadings(reading(12, '12'), reading(12, '12'))).toEqual({
      conflict: false,
      reason: null,
      candidate: null,
    });
  });

  it('keeps the regular conflict for digit differences', () => {
    expect(compareValueReadings(reading(119.25, '119.25'), reading(118.25, '118.25'))).toEqual({
      conflict: true,
      reason: 'conflict',
      candidate: 118.25,
    });
    expect(compareValueReadings(reading(65, '65'), reading(66, '66'))).toEqual({
      conflict: true,
      reason: 'conflict',
      candidate: 66,
    });
  });

  it('treats different digits with a dot mismatch as a digit conflict', () => {
    expect(compareValueReadings(reading(65.25, '65.25'), reading(6526, '6526'))).toEqual({
      conflict: true,
      reason: 'conflict',
      candidate: 6526,
    });
  });

  it('ignores a missing side', () => {
    expect(compareValueReadings(reading(null, null), reading(65.25, '65.25'))).toEqual({
      conflict: false,
      reason: null,
      candidate: null,
    });
  });

  it('keeps a leading-zero native decimal when the upscale lost its dot', () => {
    expect(compareValueReadings(reading(0.5, '0.5'), reading(5, '5'))).toEqual({
      conflict: false,
      reason: null,
      candidate: null,
    });
  });
});