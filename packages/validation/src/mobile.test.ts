import { describe, expect, it } from 'vitest';
import { maskMobile, normalizeIndianMobile, toCodeDigits, toNationalDigits } from './mobile.js';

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

describe('toNationalDigits (live input cleaning)', () => {
  it.each([
    ['', ''],
    ['9', '9'],
    ['98765 43210', '9876543210'],
    ['98765-43210', '9876543210'],
    ['९८७६५४३२१०', '9876543210'], // Devanagari digits
    ['+91 98765 43210', '9876543210'], // pasted with country code
    ['+91-9876543210', '9876543210'],
    ['919876543210', '9876543210'],
    ['09876543210', '9876543210'], // trunk zero
    ['abc9876xyz543210', '9876543210'],
    ['98765432109999', '9876543210'], // never more than 10
    ['9'.repeat(100), '9999999999'],
  ])('%j -> %j', (input, expected) => {
    expect(toNationalDigits(input)).toBe(expected);
  });

  it('keeps a real number that merely starts with 91 or 0-looking digits while typing', () => {
    expect(toNationalDigits('9187654321')).toBe('9187654321'); // a valid number starting 91
    expect(toNationalDigits('0987654321')).toBe('0987654321'); // still typing: not stripped yet
  });

  it('produces input that normalizeIndianMobile accepts for every good paste', () => {
    for (const paste of ['+91 98765 43210', '09876543210', '919876543210', '९८७६५४३२१०']) {
      expect(normalizeIndianMobile(toNationalDigits(paste))).toBe('+919876543210');
    }
  });

  it('a foreign number does not become a valid Indian one', () => {
    expect(normalizeIndianMobile(toNationalDigits('+14155552671'))).toBeNull();
  });
});

describe('toCodeDigits', () => {
  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    ['123-456', '123456'],
    ['१२३४५६', '123456'],
    ['१2३4५6', '123456'],
    ['12345678', '123456'],
    ['abc', ''],
    ['', ''],
    ['  9 8 7  ', '987'],
  ])('cleans %j to %j', (raw, expected) => {
    expect(toCodeDigits(raw)).toBe(expected);
  });

  it('does not choke on a huge paste', () => {
    expect(toCodeDigits('1'.repeat(100_000))).toBe('111111');
  });
});
