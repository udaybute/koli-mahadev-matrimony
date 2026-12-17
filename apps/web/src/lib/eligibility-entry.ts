import type { ApiResult } from '@kmm/api-client';

export type Choice = 'yes' | 'no';
export type Question = 'age' | 'community';
export type Answers = Record<Question, Choice | null>;

export const QUESTIONS: readonly Question[] = ['age', 'community'];

/**
 * Where a person who answered Yes to both goes next: the Terms and Privacy consent page (Step
 * 6e). The API only says `next: 'COMPLETE'` (the final "create my account" call), and that call
 * needs the consents, so the consent page sits in between. Change it here if the route moves.
 */
export const NEXT_AFTER_ELIGIBILITY = '/register/consent' as const;

export type AnswersCheck =
  | { ok: true; body: { isAdult: boolean; isKoliMahadevMember: boolean } }
  | { ok: false; missing: Question[] };

/**
 * Nothing is pre-selected: an unanswered question is not a "No" and not a "Yes". A "No" is
 * still sent to the API (it ends the signup there and removes the signup session), so the
 * only thing stopped here is an unanswered question.
 */
export function checkAnswers(a: Answers): AnswersCheck {
  const missing = QUESTIONS.filter((q) => a[q] === null);
  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    body: { isAdult: a.age === 'yes', isKoliMahadevMember: a.community === 'yes' },
  };
}

/** What the screen should do with the answer to "are these answers acceptable?". */
export type EligibilityOutcome =
  /** Both Yes, and the server recorded it: go to the next step. */
  | { kind: 'eligible' }
  /** A No. The server has ended the signup and removed the session and its cookie. */
  | { kind: 'ineligible' }
  /** No signup session (never started, expired after 30 minutes, or already ended). */
  | { kind: 'session-ended' }
  /** Stay here and show a message. The answers are kept. */
  | {
      kind: 'error';
      message: { source: 'api'; code: string } | { source: 'screen'; id: 'network' | 'unexpected' };
      /** Disable the button for this long, when the server said how long to wait. */
      waitSeconds?: number;
    };

/** API errors the shared catalogue has a message for (the i18n parity test guarantees it). */
const CATALOGUE_CODES = new Set(['RATE_LIMITED', 'SERVICE_UNAVAILABLE', 'MAINTENANCE', 'INTERNAL']);

export function classifyEligibility(result: ApiResult<{ next: 'COMPLETE' }>): EligibilityOutcome {
  if (result.ok) return { kind: 'eligible' };
  switch (result.code) {
    case 'ELIGIBILITY_NOT_MET':
      return { kind: 'ineligible' };
    case 'UNAUTHENTICATED':
    case 'SESSION_EXPIRED':
      return { kind: 'session-ended' };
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
      // Includes VALIDATION_FAILED: the screen can only send two true/false answers, so a
      // validation error here means something is wrong that the person cannot fix.
      return { kind: 'error', message: { source: 'screen', id: 'unexpected' } };
  }
}
