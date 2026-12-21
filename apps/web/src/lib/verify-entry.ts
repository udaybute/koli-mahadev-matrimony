import { OTP_LENGTH } from '@kmm/validation/mobile';
import type { OtpPurposeInput } from '@kmm/validation';
import type { ApiResult } from '@kmm/api-client';

export type CodeCheck = { ok: true; code: string } | { ok: false; problem: 'incomplete' };

/** `digits` is what the box holds (already cleaned by toCodeDigits). Never lets a short code out. */
export function checkCode(digits: string): CodeCheck {
  return digits.length === OTP_LENGTH && /^\d+$/.test(digits)
    ? { ok: true, code: digits }
    : { ok: false, problem: 'incomplete' };
}

/** What the screen should do with the answer to "is this code right?". */
export type VerifyOutcome =
  /** The number is proven. `outcome` (not the screen the person came from) says what happens next. */
  | { kind: 'verified'; outcome: 'LOGIN' | 'SIGNUP' }
  /** Wrong code. The same code cannot work, so the box is cleared; `attemptsLeft` when known. */
  | { kind: 'wrong'; attemptsLeft?: number }
  /** This code can no longer work, whatever is typed: a new one must be requested. */
  | { kind: 'dead'; reason: 'expired' | 'locked' }
  /** Stay here and show a message. The typed code is kept. */
  | {
      kind: 'error';
      message:
        | { source: 'api'; code: string }
        | { source: 'screen'; id: 'incomplete' | 'network' | 'unexpected' };
      /** Disable the button for this long, when the server said how long to wait. */
      waitSeconds?: number;
    };

/** API errors the shared catalogue has a message for (the i18n parity test guarantees it). */
const CATALOGUE_CODES = new Set(['RATE_LIMITED', 'SERVICE_UNAVAILABLE', 'MAINTENANCE', 'INTERNAL']);

export function classifyVerify(result: ApiResult<{ outcome: 'LOGIN' | 'SIGNUP' }>): VerifyOutcome {
  if (result.ok) return { kind: 'verified', outcome: result.data.outcome };
  switch (result.code) {
    case 'OTP_INVALID': {
      const left = result.details?.attemptsLeft;
      return typeof left === 'number' && Number.isInteger(left) && left >= 0
        ? { kind: 'wrong', attemptsLeft: left }
        : { kind: 'wrong' };
    }
    case 'OTP_EXPIRED':
      return { kind: 'dead', reason: 'expired' };
    case 'OTP_TOO_MANY_ATTEMPTS':
      return { kind: 'dead', reason: 'locked' };
    case 'VALIDATION_FAILED':
      return { kind: 'error', message: { source: 'screen', id: 'incomplete' } };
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

/**
 * Where a proven number goes next. SIGNUP: the API has opened a signup session and the next step
 * is the eligibility questions. LOGIN: the API has opened a login session and the member
 * lands on their account page (a fuller member area arrives in M3+; change it here then).
 */
export function destinationFor(outcome: 'LOGIN' | 'SIGNUP'): '/account' | '/register/eligibility' {
  return outcome === 'SIGNUP' ? '/register/eligibility' : '/account';
}

/** "Change number" and "start again" lead back to the screen the person began on. */
export function restartPathFor(purpose: OtpPurposeInput): '/register' | '/login' {
  return purpose === 'SIGNUP' ? '/register' : '/login';
}
