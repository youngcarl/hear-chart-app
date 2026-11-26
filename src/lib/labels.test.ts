import { describe, expect, it } from 'vitest';
import { assessLabels, isPlaceholderLabel } from './labels';

const flags = (labels: string[]) => assessLabels(labels).map((review) => review.needsReview);

describe('assessLabels', () => {
  it('leaves consecutive years alone', () => {
    expect(flags(['2013', '2014', '2015', '2016'])).toEqual([false, false, false, false]);
  });

  it('leaves skipped and repeated years alone', () => {
    expect(flags(['2010', '2015', '2020'])).toEqual([false, false, false]);
    expect(flags(['2020', '2020', '2021'])).toEqual([false, false, false]);
  });

  it('leaves out-of-order years alone', () => {
    expect(flags(['2020', '2015', '2010'])).toEqual([false, false, false]);
  });

  it('flags short numbers on a year axis', () => {
    expect(flags(['2013', '203', '2015'])).toEqual([false, true, false]);
    expect(flags(['2013', '209', '2015'])).toEqual([false, true, false]);
  });

  it('flags a 9xxx outlier next to 20xx years', () => {
    expect(flags(['2016', '2018', '9016'])).toEqual([false, false, true]);
    expect(flags(['2016', '2018', '9018'])).toEqual([false, false, true]);
  });

  it('marks placeholders for review', () => {
    expect(flags(['2013', '第 2 项', '2015'])).toEqual([false, true, false]);
    expect(assessLabels(['第 1 项'])[0].reason).toBe('placeholder');
  });

  it('does not treat a short numeric axis as a year axis', () => {
    expect(flags(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']))
      .toEqual(new Array(12).fill(false));
  });

  it('keeps leading-zero labels untouched and unflagged', () => {
    const labels = ['001', '002', '003'];
    expect(flags(labels)).toEqual([false, false, false]);
    expect(labels).toEqual(['001', '002', '003']);
  });

  it('flags a non-year numeric label when most labels are years', () => {
    expect(flags(['2020', '2021', '999'])).toEqual([false, false, true]);
  });

  it('does not flag a deliberately mixed numeric category', () => {
    expect(flags(['1', '19', '2019', '220', '2021', '006'])).toEqual([false, false, false, false, false, false]);
  });

  it('does not flag a set without year-like labels', () => {
    expect(flags(['100', '200', '300'])).toEqual([false, false, false]);
  });

  it('flags low-confidence labels but lets placeholders win', () => {
    const reviews = assessLabels(['2013', '2014', '第 3 项'], [0.9, 0.7, 0.4]);
    expect(reviews[0].needsReview).toBe(false);
    expect(reviews[1]).toEqual({ needsReview: true, reason: 'low-score' });
    expect(reviews[2]).toEqual({ needsReview: true, reason: 'placeholder' });
  });

  it('recognises placeholder text', () => {
    expect(isPlaceholderLabel('第 12 项')).toBe(true);
    expect(isPlaceholderLabel('2023')).toBe(false);
  });
});