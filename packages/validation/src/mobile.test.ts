import { describe, expect, it } from 'vitest';
import { maskMobile, normalizeIndianMobile } from './mobile.js';

describe('normalizeIndianMobile', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['+91-98765-43210', '+919876543210'],
    [' (98765) 43210 ', '+919876543210'],
    ['९८७६५४३२१०', '+919876543210'], // Devanagari digits
    ['६३०००१२३४५', '+916300012345'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
  });

  it.each([
    '',
    '12345',
    '5876543210', // must start 6-9
    '98765432100', // 11 digits, no leading 0
    '+14155552671', // not +91
    '+9198765432', // too short
    '98765abc10',
    '9876543210; DROP TABLE',
    '9'.repeat(30),
  ])('rejects %j', (input) => {
    expect(normalizeIndianMobile(input)).toBeNull();
  });

  it('masks all but the last four digits', () => {
    expect(maskMobile('+919876543210')).toBe('+91 ••••••3210');
  });
});

describe('normalizeIndianMobile output satisfies the API schema', () => {
  it('every accepted form becomes a number indianMobileSchema accepts', async () => {
    const { indianMobileSchema } = await import('./common.js');
    for (const input of ['9876543210', '+91 98765 43210', '९८७६५४३२१०']) {
      expect(indianMobileSchema.safeParse(normalizeIndianMobile(input)).success).toBe(true);
    }
  });
});
