import { describe, expect, it } from 'vitest';
import { nightsSince } from '@/lib/rooms';

describe('nuits passées', () => {
  it('compte une nuit par date passée, au moins 1', () => {
    const tz = 'Africa/Conakry';
    expect(nightsSince('2026-12-20T14:00:00Z', new Date('2026-12-20T20:00:00Z'), tz)).toBe(1);
    expect(nightsSince('2026-12-20T14:00:00Z', new Date('2026-12-21T10:00:00Z'), tz)).toBe(1);
    expect(nightsSince('2026-12-20T14:00:00Z', new Date('2026-12-23T10:00:00Z'), tz)).toBe(3);
  });
});
