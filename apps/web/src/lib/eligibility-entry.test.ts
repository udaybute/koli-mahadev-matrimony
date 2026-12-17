import { describe, expect, it } from 'vitest';
import type { ApiResult } from '@kmm/api-client';
import { checkAnswers, classifyEligibility, NEXT_AFTER_ELIGIBILITY } from './eligibility-entry';

type R = ApiResult<{ next: 'COMPLETE' }>;
const fail = (code: string, extra: Record<string, unknown> = {}): R =>
  ({ ok: false, status: 400, code, ...extra }) as R;

describe('checkAnswers', () => {
  it('turns two Yes answers into the API body', () => {
    expect(checkAnswers({ age: 'yes', community: 'yes' })).toEqual({
      ok: true,
      body: { isAdult: true, isKoliMahadevMember: true },
    });
  });

  it.each([
    [
      { age: 'no', community: 'yes' },
      { isAdult: false, isKoliMahadevMember: true },
    ],
    [
      { age: 'yes', community: 'no' },
      { isAdult: true, isKoliMahadevMember: false },
    ],
    [
      { age: 'no', community: 'no' },
      { isAdult: false, isKoliMahadevMember: false },
    ],
  ] as const)('still sends a No to the API, so the server ends the signup: %j', (a, body) => {
    expect(checkAnswers(a)).toEqual({ ok: true, body });
  });

  it('never treats an unanswered question as an answer', () => {
    expect(checkAnswers({ age: null, community: null })).toEqual({
      ok: false,
      missing: ['age', 'community'],
    });
    expect(checkAnswers({ age: 'yes', community: null })).toEqual({
      ok: false,
      missing: ['community'],
    });
    expect(checkAnswers({ age: null, community: 'no' })).toEqual({
      ok: false,
      missing: ['age'],
    });
  });
});

describe('classifyEligibility', () => {
  it('two Yes answers recorded: eligible', () => {
    expect(classifyEligibility({ ok: true, status: 200, data: { next: 'COMPLETE' } })).toEqual({
      kind: 'eligible',
    });
  });

  it('a No ends the signup', () => {
    expect(classifyEligibility(fail('ELIGIBILITY_NOT_MET', { status: 422 }))).toEqual({
      kind: 'ineligible',
    });
  });

  it('no signup session, or one that ran out, means starting again', () => {
    for (const code of ['UNAUTHENTICATED', 'SESSION_EXPIRED']) {
      expect(classifyEligibility(fail(code, { status: 401 }))).toEqual({ kind: 'session-ended' });
    }
  });

  it('a rate limit shows its message and how long to wait', () => {
    expect(
      classifyEligibility(fail('RATE_LIMITED', { status: 429, retryAfterSeconds: 30 })),
    ).toEqual({
      kind: 'error',
      message: { source: 'api', code: 'RATE_LIMITED' },
      waitSeconds: 30,
    });
  });

  it('server trouble shows the catalogue message', () => {
    for (const code of ['SERVICE_UNAVAILABLE', 'MAINTENANCE', 'INTERNAL']) {
      expect(classifyEligibility(fail(code, { status: 503 }))).toEqual({
        kind: 'error',
        message: { source: 'api', code },
      });
    }
  });

  it('network trouble and anything unexpected get the screen’s own messages', () => {
    expect(classifyEligibility(fail('NETWORK', { status: 0 }))).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'network' },
    });
    for (const code of ['VALIDATION_FAILED', 'SOMETHING_NEW', 'UNEXPECTED']) {
      expect(classifyEligibility(fail(code, { status: 500 }))).toEqual({
        kind: 'error',
        message: { source: 'screen', id: 'unexpected' },
      });
    }
  });
});

it('Yes to both leads to the consent page', () => {
  expect(NEXT_AFTER_ELIGIBILITY).toBe('/register/consent');
});
