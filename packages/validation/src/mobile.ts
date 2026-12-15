const DEVANAGARI_ZERO = 0x0966;

/** Turns Devanagari digits (०-९) into ASCII so Marathi and Hindi users can type naturally. */
function toAsciiDigits(input: string): string {
  return input.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - DEVANAGARI_ZERO));
}

/**
 * Normalises an Indian mobile number to E.164 (+91XXXXXXXXXX), or returns null.
 * Accepts: 9876543210, 09876543210, 919876543210, +91 98765-43210, ९८७६५४३२१०.
 * Only +91 is supported until OD-29 says otherwise.
 */
export function normalizeIndianMobile(input: string): string | null {
  if (input.length > 24) return null;
  const s = toAsciiDigits(input.trim());
  if (!/^\+?[\d\s()-]+$/.test(s)) return null;
  const hasPlus = s.startsWith('+');
  const digits = s.replace(/\D/g, '');
  let national: string;
  if (hasPlus) {
    if (!digits.startsWith('91')) return null;
    national = digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    national = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    national = digits.slice(1);
  } else {
    national = digits;
  }
  return /^[6-9]\d{9}$/.test(national) ? `+91${national}` : null;
}

/**
 * Cleans what a person types or pastes into the 10-digit box, as they type: Devanagari digits
 * become ASCII, anything that is not a digit is dropped, and a pasted country code (+91, 91) or
 * trunk zero (0) is removed. Never longer than 10 digits. Validity is checked on submit.
 */
export function toNationalDigits(raw: string): string {
  const s = toAsciiDigits(raw.slice(0, 40));
  const plus = s.trimStart().startsWith('+');
  let digits = s.replace(/\D/g, '');
  if (plus && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length >= 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length >= 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.slice(0, 10);
}

/** For screens and audit text only: +91 ••••••3210. Never log the full number. */
export function maskMobile(e164: string): string {
  return `+91 ••••••${e164.slice(-4)}`;
}

export const OTP_LENGTH = 6;

/**
 * Cleans what a person types or pastes into the code box: Devanagari digits become ASCII, spaces,
 * dashes and anything else that is not a digit are dropped ("123 456" from an SMS works), and the
 * result is never longer than the code.
 */
export function toCodeDigits(raw: string): string {
  return toAsciiDigits(raw.slice(0, 40)).replace(/\D/g, '').slice(0, OTP_LENGTH);
}
