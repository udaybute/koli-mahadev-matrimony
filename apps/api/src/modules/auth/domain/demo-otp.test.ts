import { describe, expect, it } from 'vitest';
import { isDemoMobile } from './demo-otp.js';

describe('isDemoMobile', () => {
  it('matches only the ten reserved numbers', () => {
    for (let i = 0; i <= 9; i++)
      expect(isDemoMobile(`+9199999000${String(i).padStart(2, '0')}`)).toBe(true);
    for (const n of [
      '+919999900010',
      '+919999900099',
      '+919876543210',
      '+919999800001',
      '9999900001',
    ])
      expect(isDemoMobile(n)).toBe(false);
  });
});
