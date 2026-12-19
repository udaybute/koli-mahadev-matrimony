import { describe, expect, it } from 'vitest';
import { createdForSchema } from '@kmm/validation';
import type { ApiResult } from '@kmm/api-client';
import {
  CREATED_FOR,
  NEXT_AFTER_SIGNUP,
  afterCreate,
  buildCompleteBody,
  checkConsentForm,
  classifyComplete,
  idempotencyFor,
  pickRequiredConsents,
} from './consent-entry';

const row = (
  type: string,
  locale: string,
  version: number,
  id = `${type}-${locale}-${version}`,
) => ({
  id,
  type,
  locale,
  version,
});

describe('CREATED_FOR', () => {
  it('is the same list the API accepts', () => {
    expect([...CREATED_FOR]).toEqual([...createdForSchema.options]);
  });
});

describe('pickRequiredConsents', () => {
  const rows = [
    row('TERMS', 'en', 1),
    row('PRIVACY', 'en', 1),
    row('TERMS', 'mr', 1),
    row('PRIVACY', 'mr', 1),
    row('AGE_DECLARATION', 'en', 1),
    row('COMMUNITY_DECLARATION', 'en', 1),
  ];

  it('takes Terms and Privacy in the visitor’s own language', () => {
    expect(pickRequiredConsents(rows, 'mr')).toEqual({
      terms: 'TERMS-mr-1',
      privacy: 'PRIVACY-mr-1',
    });
    expect(pickRequiredConsents(rows, 'en')).toEqual({
      terms: 'TERMS-en-1',
      privacy: 'PRIVACY-en-1',
    });
  });

  it('never picks a declaration, and does not fall back to another language', () => {
    expect(pickRequiredConsents(rows, 'hi')).toBeNull();
    expect(
      pickRequiredConsents([row('AGE_DECLARATION', 'en', 1), row('TERMS', 'en', 1)], 'en'),
    ).toBeNull();
  });

  it('prefers the newest version', () => {
    const both = [
      row('TERMS', 'en', 1),
      row('TERMS', 'en', 3),
      row('TERMS', 'en', 2),
      row('PRIVACY', 'en', 1),
    ];
    expect(pickRequiredConsents(both, 'en')?.terms).toBe('TERMS-en-3');
  });

  it('needs both', () => {
    expect(pickRequiredConsents([row('TERMS', 'en', 1)], 'en')).toBeNull();
    expect(pickRequiredConsents([], 'en')).toBeNull();
  });
});

describe('checkConsentForm', () => {
  it('lets only a fully answered form through', () => {
    expect(checkConsentForm({ createdFor: 'SON', terms: true, privacy: true })).toEqual({
      ok: true,
      createdFor: 'SON',
    });
  });

  it.each([
    [{ createdFor: null, terms: false, privacy: false }, ['createdFor', 'terms', 'privacy']],
    [{ createdFor: 'SELF', terms: false, privacy: true }, ['terms']],
    [{ createdFor: 'SELF', terms: true, privacy: false }, ['privacy']],
    [{ createdFor: null, terms: true, privacy: true }, ['createdFor']],
  ] as const)('names what is missing: %j', (form, missing) => {
    expect(checkConsentForm(form)).toEqual({ ok: false, missing });
  });
});

describe('buildCompleteBody', () => {
  it('sends exactly Terms and Privacy, with the visitor’s language', () => {
    expect(buildCompleteBody('SELF', 'hi', { terms: 't', privacy: 'p' })).toEqual({
      createdFor: 'SELF',
      locale: 'hi',
      consents: [{ consentVersionId: 't' }, { consentVersionId: 'p' }],
    });
  });
});

describe('idempotencyFor', () => {
  let n = 0;
  const newKey = () => `key-${++n}`;
  const ids = { terms: 't', privacy: 'p' };

  it('keeps the key for a retry of the same details, so no second account can follow', () => {
    const first = idempotencyFor(null, buildCompleteBody('SELF', 'en', ids), newKey);
    const retry = idempotencyFor(first, buildCompleteBody('SELF', 'en', ids), newKey);
    expect(retry).toBe(first);
  });

  it('uses a new key when anything changes', () => {
    const first = idempotencyFor(null, buildCompleteBody('SELF', 'en', ids), newKey);
    expect(idempotencyFor(first, buildCompleteBody('SON', 'en', ids), newKey).key).not.toBe(
      first.key,
    );
    expect(
      idempotencyFor(first, buildCompleteBody('SELF', 'en', { terms: 't2', privacy: 'p' }), newKey)
        .key,
    ).not.toBe(first.key);
    expect(idempotencyFor(first, buildCompleteBody('SELF', 'mr', ids), newKey).key).not.toBe(
      first.key,
    );
  });
});

type R = ApiResult<{ created: true }>;
const fail = (code: string, extra: Record<string, unknown> = {}): R =>
  ({ ok: false, status: 400, code, ...extra }) as R;

describe('classifyComplete', () => {
  it('201 means the account exists', () => {
    expect(classifyComplete({ ok: true, status: 201, data: { created: true } })).toEqual({
      kind: 'created',
    });
  });

  it('no signup session means starting again', () => {
    for (const code of ['UNAUTHENTICATED', 'SESSION_EXPIRED']) {
      expect(classifyComplete(fail(code, { status: 401 }))).toEqual({ kind: 'session-ended' });
    }
  });

  it('routes the other business answers', () => {
    expect(classifyComplete(fail('ELIGIBILITY_REQUIRED', { status: 409 }))).toEqual({
      kind: 'eligibility-required',
    });
    expect(classifyComplete(fail('CONFLICT', { status: 409 }))).toEqual({ kind: 'conflict' });
    expect(classifyComplete(fail('VALIDATION_FAILED', { status: 422 }))).toEqual({
      kind: 'consents-changed',
    });
  });

  it('a rate limit shows its message and how long to wait', () => {
    expect(classifyComplete(fail('RATE_LIMITED', { status: 429, retryAfterSeconds: 90 }))).toEqual({
      kind: 'error',
      message: { source: 'api', code: 'RATE_LIMITED' },
      waitSeconds: 90,
    });
  });

  it('a reused key asks for a fresh one next time', () => {
    expect(classifyComplete(fail('IDEMPOTENCY_KEY_REUSED', { status: 422 }))).toEqual({
      kind: 'error',
      message: { source: 'api', code: 'IDEMPOTENCY_KEY_REUSED' },
      newKeyNext: true,
    });
  });

  it('server trouble and a missing consent show the catalogue message', () => {
    for (const code of [
      'SERVICE_UNAVAILABLE',
      'MAINTENANCE',
      'INTERNAL',
      'CONSENT_REQUIRED',
      'IDEMPOTENCY_KEY_REQUIRED',
    ]) {
      expect(classifyComplete(fail(code, { status: 503 }))).toEqual({
        kind: 'error',
        message: { source: 'api', code },
      });
    }
  });

  it('network trouble and the unknown get the screen’s own messages', () => {
    expect(classifyComplete(fail('NETWORK', { status: 0 }))).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'network' },
    });
    for (const code of ['SOMETHING_NEW', 'UNEXPECTED']) {
      expect(classifyComplete(fail(code, { status: 500 }))).toEqual({
        kind: 'error',
        message: { source: 'screen', id: 'unexpected' },
      });
    }
  });
});

describe('afterCreate', () => {
  it('a login session means the account is ready', () => {
    expect(afterCreate({ ok: true, status: 200, data: {} })).toBe('ready');
  });

  it('nobody logged in (a retried request gets no cookie) means log in', () => {
    expect(afterCreate(fail('UNAUTHENTICATED', { status: 401 }))).toBe('login');
    expect(afterCreate(fail('SESSION_EXPIRED', { status: 401 }))).toBe('login');
  });

  it('a hiccup while checking does not hide that the account exists', () => {
    expect(afterCreate(fail('NETWORK', { status: 0 }))).toBe('ready');
    expect(afterCreate(fail('INTERNAL', { status: 500 }))).toBe('ready');
  });

  it('the account-ready page is the next step', () => {
    expect(NEXT_AFTER_SIGNUP).toBe('/register/complete');
  });
});
