import { describe, expect, it } from 'vitest';
import { routing } from './routing';

describe('routing', () => {
  it('always prefixes the locale and supports en, mr, hi', () => {
    expect(routing.localePrefix).toBe('always');
    expect([...routing.locales].sort()).toEqual(['en', 'hi', 'mr']);
  });
});
