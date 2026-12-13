import { describe, expect, it } from 'vitest';
import type { ApiFailure } from '@kmm/api-client';
import { checkMobile, classifyOtpRequest } from './mobile-entry';

const fail = (code: string, extra: Partial<ApiFailure> = {}): ApiFailure => ({
  ok: false,
  status: 400,
  code,
  ...extra,
});

describe('checkMobile', () => {
  it('turns ten good digits into the E.164 number the API wants', () => {
    expect(checkMobile('9876543210')).toEqual({ ok: true, mobile: '+919876543210' });
  });
  it('tells an empty box from a wrong number', () => {
    expect(checkMobile('')).toEqual({ ok: false, problem: 'required' });
    expect(checkMobile('98765')).toEqual({ ok: false, problem: 'invalid' }); // too short
    expect(checkMobile('5876543210')).toEqual({ ok: false, problem: 'invalid' }); // must start 6-9
    expect(checkMobile('1415555267')).toEqual({ ok: false, problem: 'invalid' });
  });
});

describe('classifyOtpRequest', () => {
  it("a sent code goes on to the code screen with the server's resend delay", () => {
    expect(classifyOtpRequest({ ok: true, status: 200, data: { resendAfterSeconds: 45 } })).toEqual(
      {
        kind: 'sent',
        resendAfterSeconds: 45,
      },
    );
  });

  it('a cooldown means a code was sent a moment ago: carry on, do not show an error', () => {
    expect(
      classifyOtpRequest(fail('OTP_COOLDOWN', { status: 429, retryAfterSeconds: 17 })),
    ).toEqual({
      kind: 'already-sent',
      resendAfterSeconds: 17,
    });
    expect(classifyOtpRequest(fail('OTP_COOLDOWN', { status: 429 }))).toMatchObject({
      kind: 'already-sent',
      resendAfterSeconds: 30,
    });
  });

  it.each([
    'OTP_SEND_LIMIT',
    'CAPTCHA_FAILED',
    'SMS_UNAVAILABLE',
    'SERVICE_UNAVAILABLE',
    'MAINTENANCE',
    'INTERNAL',
  ])('%s stays on the form with the shared catalogue message', (code) => {
    expect(classifyOtpRequest(fail(code))).toEqual({
      kind: 'error',
      message: { source: 'api', code },
    });
  });

  it('rate limiting also disables the button for the time the server asked for', () => {
    expect(
      classifyOtpRequest(fail('RATE_LIMITED', { status: 429, retryAfterSeconds: 90 })),
    ).toEqual({
      kind: 'error',
      message: { source: 'api', code: 'RATE_LIMITED' },
      waitSeconds: 90,
    });
  });

  it('maps server-side validation, network and anything unknown to screen messages', () => {
    expect(classifyOtpRequest(fail('VALIDATION_FAILED', { status: 422 }))).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'invalid' },
    });
    expect(classifyOtpRequest({ ok: false, status: 0, code: 'NETWORK' })).toEqual({
      kind: 'error',
      message: { source: 'screen', id: 'network' },
    });
    for (const code of ['UNEXPECTED', 'SOMETHING_NEW', 'OTP_INVALID']) {
      expect(classifyOtpRequest(fail(code))).toEqual({
        kind: 'error',
        message: { source: 'screen', id: 'unexpected' },
      });
    }
  });
});
