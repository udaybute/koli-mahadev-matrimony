import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  logoutResponseSchema,
  revokeOtherSessionsResponseSchema,
  revokeSessionResponseSchema,
  sessionListResponseSchema,
} from '@kmm/validation';
import { REDIS } from '../src/infra/redis/redis.module.js';
import type { ConsoleSmsProvider } from '../src/modules/auth/application/sms/console-sms.provider.js';
import { SMS_PROVIDER } from '../src/modules/auth/application/sms/sms-provider.js';
import { csrfTokenMatches, isAllowedOrigin } from '../src/modules/auth/http/csrf.js';
import { createTestApp } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

const ALICE = '+919876500021';
const BOB = '+919876500022';
const WEB = 'http://localhost:3000'; // the default WEB_ORIGIN
const api = (path: string) => `/api/v1${path}`;

let app: NestExpressApplication;
let sms: ConsoleSmsProvider;
let redis: Redis;
let owner: pg.Client;
let consentIds: Record<string, Record<string, string>>;

const clean = () =>
  owner.query(`
    DELETE FROM consent_record; DELETE FROM profile; DELETE FROM user_session;
    DELETE FROM signup_session; DELETE FROM otp_challenge; DELETE FROM idempotency_key;
    DELETE FROM app_user;`);

beforeAll(async () => {
  app = await createTestApp();
  sms = app.get(SMS_PROVIDER, { strict: false });
  redis = app.get(REDIS, { strict: false });
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
  const res = await request(app.getHttpServer()).get(api('/legal/consents/current'));
  consentIds = {};
  for (const c of res.body.data.consents) (consentIds[c.type] ??= {})[c.locale] = c.id;
});
afterAll(async () => {
  await clean();
  await owner.end();
  await app.close();
});
beforeEach(async () => {
  await redis.flushdb();
  await clean();
  sms.sent.length = 0;
});

const cookieOf = (res: request.Response, name: string) =>
  ((res.headers['set-cookie'] as unknown as string[] | undefined) ?? []).find((c) =>
    c.startsWith(`${name}=`),
  );
const pair = (c: string) => c.split(';')[0]!;
const clearsCookie = (res: request.Response) =>
  /km_session=;|Expires=Thu, 01 Jan 1970/.test(cookieOf(res, 'km_session') ?? '');

async function otp(mobile: string, purpose: 'SIGNUP' | 'LOGIN') {
  await owner.query('DELETE FROM otp_challenge');
  await redis.flushdb();
  const server = app.getHttpServer();
  await request(server)
    .post(api('/auth/otp/request'))
    .send({ mobile, locale: 'en', purpose, captchaToken: 'x' });
  return request(server)
    .post(api('/auth/otp/verify'))
    .send({ mobile, purpose, code: sms.sent.at(-1)?.code });
}

/** Creates the member (their first session is returned) */
async function signUp(mobile: string): Promise<string> {
  const verify = await otp(mobile, 'SIGNUP');
  const signupCookie = pair(cookieOf(verify, 'kmm_signup')!);
  const server = app.getHttpServer();
  await request(server)
    .post(api('/auth/signup/eligibility'))
    .set('Cookie', signupCookie)
    .send({ isAdult: true, isKoliMahadevMember: true });
  const res = await request(server)
    .post(api('/auth/signup/complete'))
    .set('Cookie', signupCookie)
    .set('Idempotency-Key', randomUUID())
    .send({
      createdFor: 'SELF',
      locale: 'en',
      consents: [
        { consentVersionId: consentIds.TERMS?.en },
        { consentVersionId: consentIds.PRIVACY?.en },
      ],
    });
  return pair(cookieOf(res, 'km_session')!);
}
/** Another login for an existing member: a second "device". */
async function logIn(mobile: string): Promise<string> {
  const verify = await otp(mobile, 'LOGIN');
  return pair(cookieOf(verify, 'km_session')!);
}

/** A browser-like unsafe request: cookie + Origin + the CSRF token from /me/session. */
const csrfFor = async (cookie: string): Promise<string> =>
  (await request(app.getHttpServer()).get(api('/me/session')).set('Cookie', cookie)).body.data
    .csrfToken;

async function send(
  method: 'post' | 'delete',
  path: string,
  cookie: string | undefined,
  opts: { csrf?: string | null; origin?: string | null; referer?: string } = {},
) {
  let r = request(app.getHttpServer())[method](api(path));
  if (cookie) r = r.set('Cookie', cookie);
  const csrf = opts.csrf === undefined && cookie ? await csrfFor(cookie) : opts.csrf;
  if (csrf) r = r.set('X-CSRF-Token', csrf);
  const origin = opts.origin === undefined ? WEB : opts.origin;
  if (origin) r = r.set('Origin', origin);
  if (opts.referer) r = r.set('Referer', opts.referer);
  return r;
}
const list = (cookie: string) =>
  request(app.getHttpServer()).get(api('/me/sessions')).set('Cookie', cookie);
const alive = async (cookie: string) =>
  (await request(app.getHttpServer()).get(api('/me/session')).set('Cookie', cookie)).status === 200;
const row = async (where: string) =>
  (await owner.query(`SELECT * FROM user_session WHERE ${where}`)).rows[0];

describe('CSRF and Origin protection', () => {
  it('GET /me/session returns a stable per-session token that differs between sessions', async () => {
    const a1 = await signUp(ALICE);
    const a2 = await logIn(ALICE);
    const t1 = await csrfFor(a1);
    expect(t1).toMatch(/^[0-9a-f]{64}$/);
    expect(await csrfFor(a1)).toBe(t1);
    expect(await csrfFor(a2)).not.toBe(t1);
  });

  it('refuses an unsafe request without the token, and leaves the session untouched', async () => {
    const cookie = await signUp(ALICE);
    const res = await send('post', '/auth/logout', cookie, { csrf: null });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
    expect(await alive(cookie)).toBe(true);
  });

  it("refuses a wrong token and another session's token", async () => {
    const a1 = await signUp(ALICE);
    const a2 = await logIn(ALICE);
    for (const csrf of ['x', '0'.repeat(64), await csrfFor(a2)]) {
      const res = await send('post', '/auth/logout', a1, { csrf });
      expect(res.body.error?.code).toBe('CSRF_FAILED');
    }
    expect(await alive(a1)).toBe(true);
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['the literal null origin', 'null'],
    ['a look-alike host', 'http://localhost:3000.evil.example'],
    ['the wrong scheme', 'https://localhost:3000'],
    ['an unparsable value', 'not a url'],
  ])('refuses %s as Origin even with a valid token', async (_name, origin) => {
    const cookie = await signUp(ALICE);
    const res = await send('post', '/auth/logout', cookie, { origin });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
    expect(await alive(cookie)).toBe(true);
  });

  it('falls back to Referer when there is no Origin', async () => {
    const cookie = await signUp(ALICE);
    const bad = await send('post', '/me/sessions/revoke-others', cookie, {
      origin: null,
      referer: 'https://evil.example/page',
    });
    expect(bad.body.error?.code).toBe('CSRF_FAILED');
    const good = await send('post', '/me/sessions/revoke-others', cookie, {
      origin: null,
      referer: `${WEB}/en/account`,
    });
    expect(good.status).toBe(200);
  });

  it('lets a non-browser client (no Origin, no Referer) through only with the token', async () => {
    const cookie = await signUp(ALICE);
    expect(
      (await send('post', '/me/sessions/revoke-others', cookie, { origin: null })).status,
    ).toBe(200);
    expect(
      (await send('post', '/me/sessions/revoke-others', cookie, { origin: null, csrf: null }))
        .status,
    ).toBe(403);
  });

  it('answers 401 (not 403) when there is no login at all', async () => {
    const res = await send('post', '/auth/logout', undefined, { csrf: 'whatever' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('needs no token for reads', async () => {
    const cookie = await signUp(ALICE);
    expect((await list(cookie)).status).toBe(200);
  });

  it('applies to every unsafe session route', async () => {
    const cookie = await signUp(ALICE);
    const id = (await row('true')).id;
    for (const [method, path] of [
      ['post', '/auth/logout'],
      ['post', '/me/sessions/revoke-others'],
      ['delete', `/me/sessions/${id}`],
    ] as const) {
      const res = await send(method, path, cookie, { csrf: null });
      expect(res.body.error?.code, path).toBe('CSRF_FAILED');
    }
    expect(await alive(cookie)).toBe(true);
  });
});

describe('POST /auth/logout', () => {
  it('ends only the current session, clears the cookie and answers per the contract', async () => {
    const phone = await signUp(ALICE);
    const laptop = await logIn(ALICE);
    const res = await send('post', '/auth/logout', phone);
    expect(res.status).toBe(200);
    expect(logoutResponseSchema.safeParse(res.body.data).success).toBe(true);
    expect(clearsCookie(res)).toBe(true);

    expect(await alive(phone)).toBe(false);
    const dead = await request(app.getHttpServer()).get(api('/me/session')).set('Cookie', phone);
    expect(dead.body.error.code).toBe('SESSION_EXPIRED');
    expect(await alive(laptop)).toBe(true);
    const revoked = (
      await owner.query(`SELECT revoke_reason FROM user_session WHERE revoked_at IS NOT NULL`)
    ).rows;
    expect(revoked).toEqual([{ revoke_reason: 'LOGOUT' }]);
  });

  it('a second logout with the same cookie is a 401', async () => {
    const cookie = await signUp(ALICE);
    const token = await csrfFor(cookie);
    expect((await send('post', '/auth/logout', cookie, { csrf: token })).status).toBe(200);
    const again = await send('post', '/auth/logout', cookie, { csrf: token });
    expect(again.status).toBe(401);
    expect(again.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('works for a suspended account (they must still be able to log out)', async () => {
    const cookie = await signUp(ALICE);
    await owner.query(`UPDATE app_user SET status = 'SUSPENDED'`);
    expect((await send('post', '/auth/logout', cookie)).status).toBe(200);
  });
});

describe('GET /me/sessions', () => {
  it("lists the member's live sessions, marks the current one and exposes no secrets", async () => {
    const phone = await signUp(ALICE);
    const laptop = await logIn(ALICE);
    const res = await list(laptop);
    expect(res.status).toBe(200);
    expect(sessionListResponseSchema.safeParse(res.body.data).success).toBe(true);
    const sessions = res.body.data.sessions as { id: string; current: boolean }[];
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.current)).toHaveLength(1);

    const mine = (await row(`token_hash IS NOT NULL ORDER BY created_at DESC LIMIT 1`)).id;
    expect(sessions.find((s) => s.current)?.id).toBe(mine);
    // The same list seen from the other session flags the other row.
    const other = ((await list(phone)).body.data.sessions as typeof sessions).find(
      (s) => s.current,
    );
    expect(other?.id).not.toBe(mine);

    const text = JSON.stringify(res.body);
    for (const secret of [
      'token_hash',
      'tokenHash',
      pair(phone).split('=')[1]!,
      pair(laptop).split('=')[1]!,
    ]) {
      expect(text).not.toContain(secret);
    }
    const hashes = (await owner.query('SELECT token_hash FROM user_session')).rows;
    for (const h of hashes) expect(text).not.toContain(h.token_hash);
    expect(res.body.data.sessions[0]).not.toHaveProperty('userId');
  });

  it('leaves out revoked, expired and idle sessions', async () => {
    const cookie = await signUp(ALICE);
    for (let i = 0; i < 4; i++) await logIn(ALICE);
    const ids = (await owner.query('SELECT id FROM user_session ORDER BY created_at')).rows.map(
      (r) => r.id,
    );
    await owner.query(`UPDATE user_session SET revoked_at = now() WHERE id = $1`, [ids[1]]);
    await owner.query(
      `UPDATE user_session SET expires_at = now() - interval '1 second' WHERE id = $1`,
      [ids[2]],
    );
    await owner.query(
      `UPDATE user_session SET last_seen_at = now() - interval '31 days' WHERE id = $1`,
      [ids[3]],
    );
    const shown = ((await list(cookie)).body.data.sessions as { id: string }[])
      .map((s) => s.id)
      .sort();
    expect(shown).toEqual([ids[0], ids[4]].sort());
  });

  it("never shows another member's sessions", async () => {
    const alice = await signUp(ALICE);
    await signUp(BOB);
    const shown = (await list(alice)).body.data.sessions as unknown[];
    expect(shown).toHaveLength(1);
  });

  it('is 401 without a login', async () => {
    expect((await request(app.getHttpServer()).get(api('/me/sessions'))).status).toBe(401);
  });
});

describe('DELETE /me/sessions/:id', () => {
  it("logs out another of the member's sessions and leaves the caller logged in", async () => {
    const phone = await signUp(ALICE);
    const laptop = await logIn(ALICE);
    const phoneId = (
      (await list(laptop)).body.data.sessions as { id: string; current: boolean }[]
    ).find((s) => !s.current)!.id;
    const res = await send('delete', `/me/sessions/${phoneId}`, laptop);
    expect(res.status).toBe(200);
    expect(revokeSessionResponseSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body.data).toEqual({ revoked: true, loggedOut: false });
    expect(cookieOf(res, 'km_session')).toBeUndefined();
    expect(await alive(phone)).toBe(false);
    expect(await alive(laptop)).toBe(true);
    expect((await row(`id = '${phoneId}'`)).revoke_reason).toBe('USER_REVOKED');
  });

  it('revoking the current session logs the caller out and clears the cookie', async () => {
    const cookie = await signUp(ALICE);
    const id = (await list(cookie)).body.data.sessions[0].id;
    const res = await send('delete', `/me/sessions/${id}`, cookie);
    expect(res.body.data).toEqual({ revoked: true, loggedOut: true });
    expect(clearsCookie(res)).toBe(true);
    expect(await alive(cookie)).toBe(false);
  });

  it("answers 404 identically for another member's session, an unknown id and an ended one", async () => {
    const alice = await signUp(ALICE);
    const bob = await signUp(BOB);
    const bobId = (await list(bob)).body.data.sessions[0].id;
    await logIn(ALICE);
    const endedId = (
      await row(
        `user_id = (SELECT id FROM app_user WHERE mobile_hash IS NOT NULL ORDER BY created_at LIMIT 1) ORDER BY created_at LIMIT 1`,
      )
    ).id;

    const foreign = await send('delete', `/me/sessions/${bobId}`, alice);
    const unknown = await send('delete', `/me/sessions/${randomUUID()}`, alice);
    expect(foreign.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(foreign.body.error.code).toBe('NOT_FOUND');
    expect(foreign.body.error.message).toBe(unknown.body.error.message);
    expect(await alive(bob)).toBe(true);
    expect((await row(`id = '${bobId}'`)).revoked_at).toBeNull();

    await owner.query(
      `UPDATE user_session SET revoked_at = now() WHERE id <> $1 AND user_id = (SELECT user_id FROM user_session WHERE id = $1)`,
      [endedId],
    );
    // The one left is live; ended ones now 404 too.
    const ended = (await row(`revoked_at IS NOT NULL LIMIT 1`)).id;
    expect((await send('delete', `/me/sessions/${ended}`, alice)).status).toBe(404);
  });

  it("revokes the member's own live session, including one that is idle but inside the limit", async () => {
    const phone = await signUp(ALICE);
    const laptop = await logIn(ALICE);
    const phoneId = (await row(`true ORDER BY created_at LIMIT 1`)).id;
    await owner.query(
      `UPDATE user_session SET last_seen_at = now() - interval '29 days' WHERE id = $1`,
      [phoneId],
    );
    const res = await send('delete', `/me/sessions/${phoneId}`, laptop);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ revoked: true, loggedOut: false });
    expect((await row(`id = '${phoneId}'`)).revoke_reason).toBe('USER_REVOKED');
    expect(await alive(phone)).toBe(false);
  });

  it.each([
    ['idle for 31 days', `last_seen_at = now() - interval '31 days'`],
    ['past its absolute limit', `expires_at = now() - interval '1 second'`],
  ])(
    "cannot revoke the member's own session that is %s: same 404 as an unknown id",
    async (_n, set) => {
      await signUp(ALICE);
      const laptop = await logIn(ALICE);
      const deadId = (await row(`true ORDER BY created_at LIMIT 1`)).id;
      await owner.query(`UPDATE user_session SET ${set} WHERE id = $1`, [deadId]);

      const dead = await send('delete', `/me/sessions/${deadId}`, laptop);
      const unknown = await send('delete', `/me/sessions/${randomUUID()}`, laptop);
      expect(dead.status).toBe(404);
      expect(dead.body.error.code).toBe('NOT_FOUND');
      expect(dead.body.error.message).toBe(unknown.body.error.message);
      expect(dead.body.error.details).toEqual(unknown.body.error.details);
      // Nothing was written: no revoke time, no reason.
      const after = await row(`id = '${deadId}'`);
      expect(after.revoked_at).toBeNull();
      expect(after.revoke_reason).toBeNull();
      expect(await alive(laptop)).toBe(true);
    },
  );

  it("cannot revoke another member's live session", async () => {
    const alice = await signUp(ALICE);
    const bob = await signUp(BOB);
    const bobId = (await list(bob)).body.data.sessions[0].id;
    const res = await send('delete', `/me/sessions/${bobId}`, alice);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect((await row(`id = '${bobId}'`)).revoked_at).toBeNull();
    expect(await alive(bob)).toBe(true);
  });

  it('rejects a malformed id with a validation error and no database error', async () => {
    const cookie = await signUp(ALICE);
    const res = await send('delete', '/me/sessions/not-a-uuid', cookie);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('POST /me/sessions/revoke-others', () => {
  it('ends every other live session of the member and keeps the current one', async () => {
    const a1 = await signUp(ALICE);
    const a2 = await logIn(ALICE);
    const a3 = await logIn(ALICE);
    const bob = await signUp(BOB);
    const res = await send('post', '/me/sessions/revoke-others', a3);
    expect(res.status).toBe(200);
    expect(revokeOtherSessionsResponseSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body.data).toEqual({ revoked: 2 });
    expect(await alive(a1)).toBe(false);
    expect(await alive(a2)).toBe(false);
    expect(await alive(a3)).toBe(true);
    expect(await alive(bob)).toBe(true); // another member is never touched
    expect(await list(a3).then((r) => r.body.data.sessions)).toHaveLength(1);
  });

  it('does not count sessions that had already ended, and is a no-op when alone', async () => {
    const a1 = await signUp(ALICE);
    await logIn(ALICE);
    const a3 = await logIn(ALICE);
    await owner.query(`UPDATE user_session SET revoked_at = now(), revoke_reason = 'LOGOUT'
                       WHERE id = (SELECT id FROM user_session ORDER BY created_at LIMIT 1)`);
    const first = await send('post', '/me/sessions/revoke-others', a3);
    expect(first.body.data).toEqual({ revoked: 1 });
    const again = await send('post', '/me/sessions/revoke-others', a3);
    expect(again.body.data).toEqual({ revoked: 0 });
    expect(await alive(a1)).toBe(false);
    // The original revoke reason is not overwritten.
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM user_session WHERE revoke_reason = 'LOGOUT'`,
        )
      ).rows[0].n,
    ).toBe(1);
  });
});

describe('origin and token helpers', () => {
  const allowed = 'http://localhost:3000';
  it.each([
    [{ origin: allowed }, true],
    [{ origin: 'http://localhost:3000/' }, true],
    [{ origin: 'https://evil.example' }, false],
    [{ origin: 'null' }, false],
    [{ origin: 'http://localhost:3000.evil.example' }, false],
    [{ referer: `${allowed}/mr/profile?x=1` }, true],
    [{ referer: 'https://evil.example/localhost:3000' }, false],
    [{ origin: 'https://evil.example', referer: allowed }, false], // Origin wins
    [{}, true],
  ])('isAllowedOrigin(%j) is %s', (headers, expected) => {
    expect(isAllowedOrigin(headers, allowed)).toBe(expected);
  });

  it('compares tokens exactly, and never matches a missing or different-length value', () => {
    expect(csrfTokenMatches('abc', 'abc')).toBe(true);
    expect(csrfTokenMatches('abd', 'abc')).toBe(false);
    expect(csrfTokenMatches('ab', 'abc')).toBe(false);
    expect(csrfTokenMatches('', 'abc')).toBe(false);
    expect(csrfTokenMatches(undefined, 'abc')).toBe(false);
  });
});
