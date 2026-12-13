import { normalizeIndianMobile } from '@kmm/validation/mobile';
import type { ApiResult } from '@kmm/api-client';

export type MobileCheck =
  { ok: true; mobile: string } | { ok: false; problem: 'required' | 'invalid' };

/** `digits` is what the box holds (already cleaned by toNationalDigits). */
export function checkMobile(digits: string): MobileCheck {
  if (digits.length === 0) return { ok: false, problem: 'required' };
  const mobile = normalizeIndianMobile(digits);
  return mobile ? { ok: true, mobile } : { ok: false, problem: 'invalid' };
}

/** What the screen should do with the answer to "send me a code". */
export type OtpRequestOutcome =
  /** A code is on its way: go to the code screen. */
  | { kind: 'sent'; resendAfterSeconds: number }
  /** A code was sent a moment ago and is still valid: go to the code screen as well. */
  | { kind: 'already-sent'; resendAfterSeconds: number }
  /** Stay here and show a message. `api` messages come from the shared error catalogue. */
  | {
      kind: 'error';
      message:
        | { source: 'api'; code: string }
        | { source: 'screen'; id: 'invalid' | 'network' | 'unexpected' };
      /** Disable the button for this long, when the server said how long to wait. */
      waitSeconds?: number;
    };

/** API errors the shared catalogue has a message for (the i18n parity test guarantees it). */
const CATALOGUE_CODES = new Set([
  'OTP_SEND_LIMIT',
  'RATE_LIMITED',
  'CAPTCHA_FAILED',
  'SMS_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'MAINTENANCE',
  'INTERNAL',
]);

const DEFAULT_RESEND_SECONDS = 30;

export function classifyOtpRequest(
  result: ApiResult<{ resendAfterSeconds: number }>,
): OtpRequestOutcome {
  if (result.ok) return { kind: 'sent', resendAfterSeconds: result.data.resendAfterSeconds };
  switch (result.code) {
    case 'OTP_COOLDOWN':
      // Same answer for known and unknown numbers, so this is not a hint about the account.
      return {
        kind: 'already-sent',
        resendAfterSeconds: result.retryAfterSeconds ?? DEFAULT_RESEND_SECONDS,
      };
    case 'VALIDATION_FAILED':
      return { kind: 'error', message: { source: 'screen', id: 'invalid' } };
    case 'NETWORK':
      return { kind: 'error', message: { source: 'screen', id: 'network' } };
    default:
      if (CATALOGUE_CODES.has(result.code)) {
        return {
          kind: 'error',
          message: { source: 'api', code: result.code },
          ...(result.retryAfterSeconds ? { waitSeconds: result.retryAfterSeconds } : {}),
        };
      }
      return { kind: 'error', message: { source: 'screen', id: 'unexpected' } };
  }
}
