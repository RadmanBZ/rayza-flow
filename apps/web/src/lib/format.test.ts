import { describe, expect, it } from 'vitest';
import { duration, pct, shortId } from './format';

describe('format', () => {
  it('formats durations across scales', () => {
    expect(duration(null)).toBe('—');
    expect(duration(42)).toBe('42 ms');
    expect(duration(1234)).toBe('1.23 s');
    expect(duration(75_000)).toBe('1m 15s');
    expect(duration(2 * 3_600_000 + 60_000)).toBe('2h 1m');
  });
  it('formats percentages and ids', () => {
    expect(pct(0.9756)).toBe('97.6%');
    expect(shortId('0123456789abcdef')).toBe('01234567');
  });
});
