import { describe, expect, it } from 'vitest';
import type { ApiResult } from '@kmm/api-client';
import { classifyLogout, classifyReadySession } from './account-ready';

const ok: ApiResult<unknown> = { ok: true, status: 200, data: {} };
const fail = (code: string, status = 400): ApiResult<unknown> => ({ ok: false, status, code });

describe('classifyReadySession', () => {
  it('shows the screen for a logged-in member', () => {
    expect(classifyReadySession(ok)).toBe('ready');
  });
  it.each(['UNAUTHENTICATED', 'SESSION_EXPIRED'])('sends %s to the login page', (code) => {
    expect(classifyReadySession(fail(code, 401))).toBe('login');
  });
  it('tells a network failure apart from a server error', () => {
    expect(classifyReadySession(fail('NETWORK', 0))).toBe('network');
    expect(classifyReadySession(fail('INTERNAL', 500))).toBe('error');
    expect(classifyReadySession(fail('RATE_LIMITED', 429))).toBe('error');
  });
});

describe('classifyLogout', () => {
  it('treats success and an already-ended session as done', () => {
    expect(classifyLogout(ok)).toEqual({ kind: 'done' });
    expect(classifyLogout(fail('UNAUTHENTICATED', 401))).toEqual({ kind: 'done' });
    expect(classifyLogout(fail('SESSION_EXPIRED', 401))).toEqual({ kind: 'done' });
  });
  it('asks for a fresh token on CSRF_FAILED', () => {
    expect(classifyLogout(fail('CSRF_FAILED', 403))).toEqual({ kind: 'refresh-token' });
  });
  it('reports network and other errors without logging out', () => {
    expect(classifyLogout(fail('NETWORK', 0))).toEqual({ kind: 'network' });
    expect(classifyLogout(fail('RATE_LIMITED', 429))).toEqual({
      kind: 'error',
      code: 'RATE_LIMITED',
    });
  });
});
