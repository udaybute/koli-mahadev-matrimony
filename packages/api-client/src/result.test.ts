import { describe, expect, it } from 'vitest';
import { settle } from './result.js';

const reply = (status: number, body?: unknown, headers: Record<string, string> = {}) => {
  const response = new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
  return response.ok ? { data: body, response } : { error: body, response };
};
const failure = (code: string, details?: unknown) => ({
  error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) },
});

describe('settle', () => {
  it('unwraps the { data } envelope of a success', async () => {
    const r = await settle(Promise.resolve(reply(200, { data: { outcome: 'LOGIN' } })));
    expect(r).toEqual({ ok: true, status: 200, data: { outcome: 'LOGIN' } });
  });

  it('turns an API error into its code, request id and status', async () => {
    const r = await settle(Promise.resolve(reply(400, failure('OTP_INVALID'))));
    expect(r).toEqual({
      ok: false,
      status: 400,
      code: 'OTP_INVALID',
      requestId: 'req-1',
      details: undefined,
    });
  });

  it('reads the wait from the details, and falls back to the Retry-After header', async () => {
    const a = await settle(
      Promise.resolve(
        reply(429, failure('OTP_COOLDOWN', { retryAfterSeconds: 12.2 }), { 'retry-after': '99' }),
      ),
    );
    expect(a).toMatchObject({ ok: false, code: 'OTP_COOLDOWN', retryAfterSeconds: 13 });
    const b = await settle(
      Promise.resolve(reply(429, failure('RATE_LIMITED'), { 'retry-after': '30' })),
    );
    expect(b).toMatchObject({ retryAfterSeconds: 30 });
    const c = await settle(Promise.resolve(reply(429, failure('RATE_LIMITED'))));
    expect(c).not.toHaveProperty('retryAfterSeconds');
  });

  it('ignores a nonsense wait value', async () => {
    const r = await settle(
      Promise.resolve(reply(429, failure('OTP_COOLDOWN', { retryAfterSeconds: 'soon' }))),
    );
    expect(r).not.toHaveProperty('retryAfterSeconds');
  });

  it('passes field errors through', async () => {
    const fields = [{ path: 'mobile', code: 'invalid_format' }];
    const r = await settle(Promise.resolve(reply(422, failure('VALIDATION_FAILED', { fields }))));
    expect(r).toMatchObject({ ok: false, code: 'VALIDATION_FAILED', fields });
  });

  it('never throws: a dropped connection is NETWORK', async () => {
    const r = await settle(Promise.reject(new TypeError('Failed to fetch')));
    expect(r).toEqual({ ok: false, status: 0, code: 'NETWORK' });
  });

  it('an error page that is not our envelope is UNEXPECTED, with its status', async () => {
    const response = new Response('<html>Bad gateway</html>', { status: 502 });
    expect(await settle(Promise.resolve({ error: '<html>Bad gateway</html>', response }))).toEqual({
      ok: false,
      status: 502,
      code: 'UNEXPECTED',
    });
    // A 200 without the envelope is also not trusted.
    const ok = new Response('{}', { status: 200 });
    expect(await settle(Promise.resolve({ data: {}, response: ok }))).toMatchObject({
      ok: false,
      code: 'UNEXPECTED',
    });
  });
});
