import { describe, expect, it } from 'vitest';
import { formatDateTime, toIsoDateTime } from './formatTime';

describe('formatTime', () => {
  it('formats ISO date-time strings', () => {
    expect(formatDateTime('2026-09-14T12:34:56.789Z')).toBe(
      '2026-09-14 12:34:56',
    );
  });

  it('formats millisecond timestamps returned by the API', () => {
    const value = formatDateTime(1789004586092);
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(value).not.toBe('-');
  });

  it('supports empty values and numeric timestamp strings', () => {
    expect(formatDateTime()).toBe('-');
    expect(formatDateTime(null)).toBe('-');
    expect(formatDateTime('1789004586092')).not.toBe('-');
  });

  it('keeps ISO date-time submission formatting', () => {
    expect(toIsoDateTime('2026-09-14 12:34:56')).toBe(
      '2026-09-14T12:34:56',
    );
  });
});
