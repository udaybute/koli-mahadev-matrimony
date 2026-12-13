import { describe, expect, it } from 'vitest';
import { createSessionApi } from './session-api';

interface Seen {
  method: string;
  url: string;
  csrf: string | null;
  credentials: RequestCredentials;
}

/** A fake API: records requests and answers /me/session per `session`. */
function fakeApi(initial: 'in' | 'out' | 'down') {
  const state = { session: initial };
  const seen: Seen[] = [];
  const fetchImpl = (async (input: Request | string | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    seen.push({
      method: req.method,
      url: new URL(req.url).pathname,
      csrf: req.headers.get('x-csrf-token'),
      credentials: req.credentials,
    });
    const path = new URL(req.url).pathname;
    if (path === '/api/v1/me/session') {
      const session = state.session;
      if (session === 'down') throw new TypeError('Failed to fetch');
      return session === 'in'
        ? Response.json({
            data: {
              account: {
                id: '0198a000-0000-7000-8000-000000000001',
                status: 'ACTIVE',
                locale: 'mr',
              },
              csrfToken: 'tok-abc',
            },
          })
        : Response.json(
            { error: { code: 'UNAUTHENTICATED', message: 'x', requestId: 'r' } },
            { status: 401 },
          );
    }
    return Response.json({ data: { loggedOut: true } });
  }) as typeof fetch;
  return { seen, fetchImpl, state };
}

describe('session api', () => {
  it('sends no CSRF header before the session is loaded', async () => {
    const { seen, fetchImpl } = fakeApi('in');
    const s = createSessionApi({ baseUrl: 'http://api.test', fetch: fetchImpl });
    await s.api.POST('/api/v1/auth/logout');
    expect(seen[0]?.csrf).toBeNull();
  });

  it('loads the session, keeps the token away from the result, and sends it on unsafe requests only', async () => {
    const { seen, fetchImpl } = fakeApi('in');
    const s = createSessionApi({ baseUrl: 'http://api.test', fetch: fetchImpl });
    const r = await s.loadSession();
    expect(r).toEqual({
      ok: true,
      status: 200,
      data: {
        account: { id: '0198a000-0000-7000-8000-000000000001', status: 'ACTIVE', locale: 'mr' },
      },
    });
    expect(JSON.stringify(r)).not.toContain('tok-abc');
    expect(s.hasCsrfToken()).toBe(true);

    await s.api.POST('/api/v1/auth/logout');
    await s.api.GET('/api/v1/me/sessions');
    const post = seen.find((x) => x.method === 'POST');
    const get = seen.filter((x) => x.method === 'GET').at(-1);
    expect(post?.csrf).toBe('tok-abc');
    expect(get?.csrf).toBeNull();
  });

  it('always sends cookies (credentials: include)', async () => {
    const { seen, fetchImpl } = fakeApi('in');
    const s = createSessionApi({ baseUrl: 'http://api.test', fetch: fetchImpl });
    await s.loadSession();
    expect(seen.every((x) => x.credentials === 'include')).toBe(true);
  });

  it('a 401 means "not logged in" and leaves no token behind', async () => {
    const { fetchImpl } = fakeApi('in');
    const s = createSessionApi({ baseUrl: 'http://api.test', fetch: fetchImpl });
    await s.loadSession();
    expect(s.hasCsrfToken()).toBe(true);
    const out = createSessionApi({ baseUrl: 'http://api.test', fetch: fakeApi('out').fetchImpl });
    const r = await out.loadSession();
    expect(r).toMatchObject({ ok: false, status: 401, code: 'UNAUTHENTICATED' });
    expect(out.hasCsrfToken()).toBe(false);
  });

  it('forgets the token on demand, and when the session reload fails', async () => {
    const live = fakeApi('in');
    const s = createSessionApi({ baseUrl: 'http://api.test', fetch: live.fetchImpl });
    await s.loadSession();
    s.forgetSession();
    expect(s.hasCsrfToken()).toBe(false);
    await s.api.POST('/api/v1/auth/logout');
    expect(live.seen.at(-1)?.csrf).toBeNull();
  });

  it('a reload that finds the login gone (401, or the network down) drops the old token', async () => {
    const fake = fakeApi('in');
    const s = createSessionApi({ baseUrl: 'http://api.test', fetch: fake.fetchImpl });
    await s.loadSession();
    expect(s.hasCsrfToken()).toBe(true);
    fake.state.session = 'out';
    expect((await s.loadSession()).ok).toBe(false);
    expect(s.hasCsrfToken()).toBe(false);

    fake.state.session = 'in';
    await s.loadSession();
    fake.state.session = 'down';
    expect(await s.loadSession()).toMatchObject({ code: 'NETWORK' });
    expect(s.hasCsrfToken()).toBe(false);
    await s.api.POST('/api/v1/auth/logout');
    expect(fake.seen.at(-1)?.csrf).toBeNull();
  });

  it('reports a dropped connection as NETWORK instead of throwing', async () => {
    const s = createSessionApi({ baseUrl: 'http://api.test', fetch: fakeApi('down').fetchImpl });
    expect(await s.loadSession()).toEqual({ ok: false, status: 0, code: 'NETWORK' });
  });
});
