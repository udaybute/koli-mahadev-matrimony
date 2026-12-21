import { describe, expect, it } from 'vitest';
import type { ApiResult } from '@kmm/api-client';
import { checkCode, classifyVerify, destinationFor, restartPathFor } from './verify-entry';

type R = ApiResult<{ outcome: 'LOGIN' | 'SIGNUP' }>;
const fail = (code: string, extra: Record<string, unknown> = {}): R =>
  ({ ok: false, status: 400, code, ...extra }) as R;

describe('checkCode', () => {
  it('lets only a full six-digit code through', () => {
    expect(checkCode('123456')).toEqual({ ok: true, code: '123456' });
    expect(checkCode('12345')).toEqual({ ok: false, problem: 'incomplete' });
    expect(checkCode('')).toEqual({ ok: false, problem: 'incomplete' });
    expect(checkCode('1234567')).toEqual({ ok: false, problem: 'incomplete' });
    expect(checkCode('12345a')).toEqual({ ok: false, problem: 'incomplete' });
  });
});

describe('classifyVerify', () => {
  it('passes on what the server says happened, not what the person asked for', () => {
    expect(classifyVerify({ ok: true, status: 200, data: { outcome: 'LOGIN' } })).toEqual({
      kind: 'verified',
      outcome: 'LOGIN',
    });
    expect(classifyVerify({ ok: true, status: 200, data: { outcome: 'SIGNUP' } })).toEqual({
      kind: 'verified',
      outcome: 'SIGNUP',
    });
  });

  it('a wrong code reports the attempts left when the server says so', () => {
    expect(classifyVerify(fail('OTP_INVALID', { details: { attemptsLeft: 3 } }))).toEqual({
      kind: 'wrong',
      attemptsLeft: 3,
    });
    expect(classifyVerify(fail('OTP_INVALID', { details: { attemptsLeft: 0 } }))).toEqual({
      kind: 'wrong',
      attemptsLeft: 0,
    });
  });

  it.each([
    ['missing', undefined],
    ['not a number', { attemptsLeft: '3' }],
    ['negative', { attemptsLeft: -1 }],
    ['fractional', { attemptsLeft: 1.5 }],
  ])('a wrong code without a usable count shows no count: %s', (_n, details) => {
    expect(classifyVerify(fail('OTP_INVALID', details ? { details } : {}))).toEqual({
      kind: 'wrong',
    });
  });

  it('an expired or used-up code needs a new one', () => {
    expect(classifyVerify(fail('OTP_EXPIRED'))).toEqual({ kind: 'dead', reason: 'expired' });
    expect(classifyVerify(fail('OTP_TOO_MANY_ATTEMPTS', { status: 429 }))).toEqual({
      kind: 'dead',
      reason: 'locked',
    });
  });

  it('a rate limit shows its message and how long to wait', () => {
    expect(classifyVerify(fail('RATE_LIMITED', { status: 429, retryAfterSeconds: 42 }))).toEqual({
      kind: 'error',
      message: { source: 'api', code: 'RATE_LIMITED' },
      waitSeconds: 42,
    });
  });

  it('server trouble shows the catalogue message and does not disable the button', () => {
    for (const code of ['SERVICE_UNAVAILABLE', 'MAINTENANCE', 'INTERNAL']) {
      expect(classifyVerify(fail(code, { status: 503 }))).toEqual({
        kind: 'error',
        message: { source: 'api', code },
      });
    }
  });

  it('network trouble, bad input and the unknown get the screen’s own messages', () => {
    expect(classifyVerify(fail('NETWORK', { status: 0 }))).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'network' },
    });
    expect(classifyVerify(fail('VALIDATION_FAILED', { status: 422 }))).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'incomplete' },
    });
    expect(classifyVerify(fail('SOMETHING_NEW', { status: 500 }))).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'unexpected' },
    });
    expect(classifyVerify(fail('UNEXPECTED', { status: 502 }))).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'unexpected' },
    });
  });
});

describe('where to go next', () => {
  it('sends a new member to the eligibility questions and a returning one home', () => {
    expect(destinationFor('SIGNUP')).toBe('/register/eligibility');
    expect(destinationFor('LOGIN')).toBe('/account');
  });

  it('change-number leads back to the screen the person started on', () => {
    expect(restartPathFor('SIGNUP')).toBe('/register');
    expect(restartPathFor('LOGIN')).toBe('/login');
  });
});
