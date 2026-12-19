import type { ApiResult } from '@kmm/api-client';
import type { CreatedFor } from '@kmm/validation';

/** Who the profile is for. Kept in step with the API's list by consent-entry.test.ts. */
export const CREATED_FOR = [
  'SELF',
  'SON',
  'DAUGHTER',
  'BROTHER',
  'SISTER',
  'OTHER_FAMILY',
] as const satisfies readonly CreatedFor[];

/** After the account exists. The full "account ready" screen arrives with the profile steps. */
export const NEXT_AFTER_SIGNUP = '/register/complete' as const;

type Locale = 'en' | 'mr' | 'hi';

interface ConsentRow {
  id: string;
  type: string;
  locale: string;
  version: number;
}

/**
 * The current Terms and Privacy versions in the visitor's language: the two ids the API wants
 * back. If either is missing the account cannot be created, so the screen must not pretend.
 * The declarations (age, community) are attached by the server and are not sent from here.
 */
export function pickRequiredConsents(
  rows: readonly ConsentRow[],
  locale: Locale,
): { terms: string; privacy: string } | null {
  const newest = (type: string) =>
    rows
      .filter((r) => r.type === type && r.locale === locale)
      .sort((a, b) => b.version - a.version)[0]?.id;
  const terms = newest('TERMS');
  const privacy = newest('PRIVACY');
  return terms && privacy ? { terms, privacy } : null;
}

export interface ConsentForm {
  createdFor: CreatedFor | null;
  terms: boolean;
  privacy: boolean;
}
export type ConsentField = 'createdFor' | 'terms' | 'privacy';

export type FormCheck =
  { ok: true; createdFor: CreatedFor } | { ok: false; missing: ConsentField[] };

/** Nothing is pre-chosen or pre-ticked, and nothing is accepted for the person. */
export function checkConsentForm(f: ConsentForm): FormCheck {
  const missing: ConsentField[] = [];
  if (f.createdFor === null) missing.push('createdFor');
  if (!f.terms) missing.push('terms');
  if (!f.privacy) missing.push('privacy');
  return f.createdFor !== null && missing.length === 0
    ? { ok: true, createdFor: f.createdFor }
    : { ok: false, missing };
}

export function buildCompleteBody(
  createdFor: CreatedFor,
  locale: Locale,
  ids: { terms: string; privacy: string },
) {
  return {
    createdFor,
    locale,
    consents: [{ consentVersionId: ids.terms }, { consentVersionId: ids.privacy }],
  };
}

export interface IdempotencyKey {
  key: string;
  fingerprint: string;
}

/**
 * The key for this attempt. The same details always get the same key, so a retry after a lost
 * reply is recognised by the server and cannot create a second account. Different details get a
 * new key (the server refuses one key used with two different requests).
 */
export function idempotencyFor(
  previous: IdempotencyKey | null,
  body: object,
  newKey: () => string,
): IdempotencyKey {
  const fingerprint = JSON.stringify(body);
  return previous && previous.fingerprint === fingerprint
    ? previous
    : { key: newKey(), fingerprint };
}

/** What the screen should do with the answer to "create the account". */
export type CompleteOutcome =
  /** The account exists. Check the login before moving on (see `afterCreate`). */
  | { kind: 'created' }
  /** No signup session: never started, ran out (30 minutes), or already used. */
  | { kind: 'session-ended' }
  /** The eligibility answers were not recorded: go back to them. */
  | { kind: 'eligibility-required' }
  /** An account may already exist for this number. */
  | { kind: 'conflict' }
  /** The Terms or Privacy Policy changed while the page was open: reload them, ask again. */
  | { kind: 'consents-changed' }
  /** Stay here and show a message. The choices are kept. */
  | {
      kind: 'error';
      message: { source: 'api'; code: string } | { source: 'screen'; id: 'network' | 'unexpected' };
      /** Disable the button for this long, when the server said how long to wait. */
      waitSeconds?: number;
      /** The key can no longer be used for a retry. */
      newKeyNext?: boolean;
    };

const CATALOGUE_CODES = new Set([
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'MAINTENANCE',
  'INTERNAL',
  'CONSENT_REQUIRED',
]);

export function classifyComplete(result: ApiResult<{ created: true }>): CompleteOutcome {
  if (result.ok) return { kind: 'created' };
  switch (result.code) {
    case 'UNAUTHENTICATED':
    case 'SESSION_EXPIRED':
      return { kind: 'session-ended' };
    case 'ELIGIBILITY_REQUIRED':
      return { kind: 'eligibility-required' };
    case 'CONFLICT':
      return { kind: 'conflict' };
    case 'VALIDATION_FAILED':
      // The only way the screen can send something invalid is a consent version that has been
      // replaced since the page loaded.
      return { kind: 'consents-changed' };
    case 'NETWORK':
      return { kind: 'error', message: { source: 'screen', id: 'network' } };
    case 'IDEMPOTENCY_KEY_REUSED':
      return {
        kind: 'error',
        message: { source: 'api', code: 'IDEMPOTENCY_KEY_REUSED' },
        newKeyNext: true,
      };
    default:
      if (CATALOGUE_CODES.has(result.code) || result.code === 'IDEMPOTENCY_KEY_REQUIRED') {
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
 * Only the request that really created the account receives the login cookie; a retried request
 * (after a lost reply) gets the saved answer without one. So after "created" the screen asks who
 * is logged in. A clear "nobody" sends the person to log in; anything else (including a network
 * hiccup) carries on, because the account does exist.
 */
export function afterCreate(session: ApiResult<unknown>): 'ready' | 'login' {
  if (session.ok) return 'ready';
  return session.code === 'UNAUTHENTICATED' || session.code === 'SESSION_EXPIRED'
    ? 'login'
    : 'ready';
}
