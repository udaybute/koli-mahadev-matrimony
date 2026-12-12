import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { meSessionResponseSchema } from '@kmm/validation';
import { REDIS } from '../src/infra/redis/redis.module.js';
import type { ConsoleSmsProvider } from '../src/modules/auth/application/sms/console-sms.provider.js';
import { SMS_PROVIDER } from '../src/modules/auth/application/sms/sms-provider.js';
import { SessionService } from '../src/modules/auth/application/session.service.js';
import { describeDevice, ipPrefix } from '../src/modules/auth/domain/client-context.js';
import { createTestApp } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

const MOBILE = '+919876500011';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
const api = (path: string) => `/api/v1${path}`;
const DAY_MS = 24 * 3600 * 1000;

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

const cookiesOf = (res: request.Response): string[] =>
  (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
const find = (res: request.Response, name: string) =>
  cookiesOf(res).find((c) => c.startsWith(`${name}=`));
const pair = (setCookie: string) => setCookie.split(';')[0]!;

async function otpFlow(purpose: 'SIGNUP' | 'LOGIN') {
  const server = app.getHttpServer();
  // Skip the resend cooldown between flows in one test; limits are tested in auth-abuse.test.ts.
  await owner.query('DELETE FROM otp_challenge');
  await redis.flushdb();
  await request(server)
    .post(api('/auth/otp/request'))
    .send({ mobile: MOBILE, locale: 'en', purpose, captchaToken: 'x' });
  return request(server)
    .post(api('/auth/otp/verify'))
    .set('User-Agent', UA)
    .send({ mobile: MOBILE, purpose, code: sms.sent.at(-1)?.code });
}

const body = () => ({
  createdFor: 'SELF',
  locale: 'en',
  consents: [
    { consentVersionId: consentIds.TERMS?.en },
    { consentVersionId: consentIds.PRIVACY?.en },
  ],
});

/** Full signup. Returns the complete response (with the session cookie) and the signup cookie. */
async function signUp(key: string = randomUUID()) {
  const verify = await otpFlow('SIGNUP');
  const signupCookie = pair(find(verify, 'kmm_signup')!);
  await request(app.getHttpServer())
    .post(api('/auth/signup/eligibility'))
    .set('Cookie', signupCookie)
    .send({ isAdult: true, isKoliMahadevMember: true });
  const res = await request(app.getHttpServer())
    .post(api('/auth/signup/complete'))
    .set('Cookie', signupCookie)
    .set('Idempotency-Key', key)
    .set('User-Agent', UA)
    .send(body());
  return { res, signupCookie, key };
}

const me = (cookie?: string) => {
  const r = request(app.getHttpServer()).get(api('/me/session'));
  return cookie ? r.set('Cookie', cookie) : r;
};
const sessions = async () =>
  (await owner.query('SELECT * FROM user_session ORDER BY created_at')).rows;

describe('login session', () => {
  it('signing in sets a hardened cookie, stores only a hash and answers /me/session', async () => {
    await signUp();
    await owner.query('DELETE FROM user_session'); // log in from a clean slate
    const res = await otpFlow('LOGIN');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { outcome: 'LOGIN' } });

    const set = find(res, 'km_session')!;
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    expect(set).toMatch(/Path=\//);
    expect(set).not.toMatch(/Secure/i); // only in production
    const maxAge = Number(/Max-Age=(\d+)/i.exec(set)![1]);
    expect(maxAge).toBe(90 * 24 * 3600);
    expect(find(res, 'kmm_signup')).toBeUndefined();

    const token = pair(set).split('=')[1]!;
    expect(JSON.stringify(res.body)).not.toContain(token);

    const rows = await sessions();
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].token_hash).not.toContain(token);
    expect(rows[0].device_label).toBe('Chrome on Windows');
    expect(rows[0].family_id).toBe(rows[0].id);
    expect(rows[0].revoked_at).toBeNull();
    const span = (
      await owner.query(
        `SELECT extract(epoch FROM (expires_at - created_at)) AS s FROM user_session`,
      )
    ).rows[0].s;
    expect(Number(span)).toBeCloseTo(90 * 24 * 3600, -1);

    const who = await me(pair(set));
    expect(who.status).toBe(200);
    expect(meSessionResponseSchema.safeParse(who.body.data).success).toBe(true);
    expect(who.body.data.account).toMatchObject({ status: 'ACTIVE', locale: 'en' });
  });

  it('every login gets a different token and its own row (no fixation, no reuse)', async () => {
    await signUp();
    await owner.query('DELETE FROM user_session');
    const a = pair(find(await otpFlow('LOGIN'), 'km_session')!);
    const b = pair(find(await otpFlow('LOGIN'), 'km_session')!);
    expect(a).not.toBe(b);
    expect(await sessions()).toHaveLength(2);
    expect((await me(a)).status).toBe(200);
    expect((await me(b)).status).toBe(200);
  });

  it('a client-supplied session cookie is never adopted at login', async () => {
    await signUp();
    await owner.query('DELETE FROM user_session');
    const server = app.getHttpServer();
    await owner.query('DELETE FROM otp_challenge');
    await redis.flushdb();
    await request(server)
      .post(api('/auth/otp/request'))
      .send({ mobile: MOBILE, locale: 'en', purpose: 'LOGIN', captchaToken: 'x' });
    const res = await request(server)
      .post(api('/auth/otp/verify'))
      .set('Cookie', 'km_session=attacker-chosen-value')
      .send({ mobile: MOBILE, purpose: 'LOGIN', code: sms.sent.at(-1)?.code });
    const issued = pair(find(res, 'km_session')!);
    expect(issued).not.toContain('attacker-chosen-value');
    expect((await me('km_session=attacker-chosen-value')).status).toBe(401);
  });

  it('a signup verify does not create a login session', async () => {
    const res = await otpFlow('SIGNUP');
    expect(res.body).toEqual({ data: { outcome: 'SIGNUP' } });
    expect(find(res, 'km_session')).toBeUndefined();
    expect(await sessions()).toHaveLength(0);
  });
});

describe('signup completion session', () => {
  it('logs the new member in inside the same transaction', async () => {
    const { res } = await signUp();
    expect(res.status).toBe(201);
    const set = find(res, 'km_session')!;
    expect(set).toMatch(/HttpOnly/i);
    expect(find(res, 'kmm_signup')).toMatch(/Expires=Thu, 01 Jan 1970|kmm_signup=;/);
    expect(await sessions()).toHaveLength(1);
    const who = await me(pair(set));
    expect(who.status).toBe(200);
    const user = (await owner.query('SELECT id FROM app_user')).rows[0];
    expect(who.body.data.account.id).toBe(user.id);
  });

  it('does not issue another session when the same request is replayed', async () => {
    const { res, signupCookie, key } = await signUp();
    expect(find(res, 'km_session')).toBeDefined();
    const replay = await request(app.getHttpServer())
      .post(api('/auth/signup/complete'))
      .set('Cookie', signupCookie)
      .set('Idempotency-Key', key)
      .send(body());
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(find(replay, 'km_session')).toBeUndefined();
    expect(await sessions()).toHaveLength(1);
  });

  it('rolls the whole signup back if the session cannot be stored', async () => {
    const verify = await otpFlow('SIGNUP');
    const signupCookie = pair(find(verify, 'kmm_signup')!);
    const server = app.getHttpServer();
    await request(server)
      .post(api('/auth/signup/eligibility'))
      .set('Cookie', signupCookie)
      .send({ isAdult: true, isKoliMahadevMember: true });

    // NOT VALID still checks every new row.
    await owner.query(
      'ALTER TABLE user_session ADD CONSTRAINT zz_force_fail CHECK (false) NOT VALID',
    );
    try {
      const res = await request(server)
        .post(api('/auth/signup/complete'))
        .set('Cookie', signupCookie)
        .set('Idempotency-Key', randomUUID())
        .send(body());
      expect(res.status).toBe(500);
      expect(find(res, 'km_session')).toBeUndefined();
    } finally {
      await owner.query('ALTER TABLE user_session DROP CONSTRAINT zz_force_fail');
    }
    for (const t of ['app_user', 'profile', 'consent_record', 'user_session']) {
      expect((await owner.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n).toBe(0);
    }
    // The signup session survived, so the member can simply try again.
    expect((await owner.query('SELECT count(*)::int AS n FROM signup_session')).rows[0].n).toBe(1);
    const retry = await request(server)
      .post(api('/auth/signup/complete'))
      .set('Cookie', signupCookie)
      .set('Idempotency-Key', randomUUID())
      .send(body());
    expect(retry.status).toBe(201);
    expect(find(retry, 'km_session')).toBeDefined();
  });
});

describe('GET /me/session guard', () => {
  it('401 UNAUTHENTICATED without a cookie', async () => {
    const res = await me();
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('401 SESSION_EXPIRED for an unknown token', async () => {
    const res = await me('km_session=not-a-real-token');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('ignores the signup cookie as a login credential', async () => {
    const verify = await otpFlow('SIGNUP');
    const res = await me(pair(find(verify, 'kmm_signup')!));
    expect(res.status).toBe(401);
  });

  describe('expiry, decided by the database clock', () => {
    let cookie: string;
    beforeEach(async () => {
      cookie = pair(find((await signUp()).res, 'km_session')!);
      expect((await me(cookie)).status).toBe(200);
    });
    const set = (sql: string) => owner.query(`UPDATE user_session SET ${sql}`);

    it('absolute limit', async () => {
      await set(`expires_at = now() - interval '1 second'`);
      expect((await me(cookie)).body.error.code).toBe('SESSION_EXPIRED');
    });

    it('idle limit: 31 days idle fails, 29 days idle passes and slides the window', async () => {
      await set(`last_seen_at = now() - interval '31 days'`);
      expect((await me(cookie)).status).toBe(401);
      await set(`last_seen_at = now() - interval '29 days'`);
      expect((await me(cookie)).status).toBe(200);
      const idleDays = (
        await owner.query(
          `SELECT extract(epoch FROM (now() - last_seen_at)) / 86400 AS d FROM user_session`,
        )
      ).rows[0].d;
      expect(Number(idleDays)).toBeLessThan(0.01);
    });

    it('revoked session', async () => {
      await set(`revoked_at = now(), revoke_reason = 'test'`);
      expect((await me(cookie)).body.error.code).toBe('SESSION_EXPIRED');
    });

    it('deleted account', async () => {
      await owner.query(`UPDATE app_user SET status = 'DELETED'`);
      expect((await me(cookie)).status).toBe(401);
    });

    it('still answers for a paused or suspended account (policy is decided per route later)', async () => {
      await owner.query(`UPDATE app_user SET status = 'SUSPENDED'`);
      const res = await me(cookie);
      expect(res.status).toBe(200);
      expect(res.body.data.account.status).toBe('SUSPENDED');
    });

    it('touches last_seen_at at most every 5 minutes', async () => {
      await set(`last_seen_at = now() - interval '1 minute'`);
      const before = (await owner.query('SELECT last_seen_at FROM user_session')).rows[0]
        .last_seen_at;
      await me(cookie);
      const same = (await owner.query('SELECT last_seen_at FROM user_session')).rows[0]
        .last_seen_at;
      expect(same.getTime()).toBe(before.getTime());

      await set(`last_seen_at = now() - interval '6 minutes'`);
      const old = (await owner.query('SELECT last_seen_at FROM user_session')).rows[0].last_seen_at;
      await me(cookie);
      const after = (await owner.query('SELECT last_seen_at FROM user_session')).rows[0]
        .last_seen_at;
      expect(after.getTime()).toBeGreaterThan(old.getTime() + 5 * 60 * 1000);
      expect(Date.now() - after.getTime()).toBeLessThan(DAY_MS);
    });
  });
});

describe('purgeEnded retention', () => {
  /** One live member plus a row per scenario, each with its own token hash. */
  async function seed(rows: Record<string, { seen?: string; expires?: string; revoked?: string }>) {
    await signUp(); // creates the member and one active session ("signup")
    const userId = (await owner.query('SELECT id FROM app_user')).rows[0].id as string;
    for (const [name, r] of Object.entries(rows)) {
      await owner.query(
        `INSERT INTO user_session (id, user_id, token_hash, family_id, device_label,
                                   last_seen_at, expires_at, revoked_at)
         VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), 'test',
                 now() - $3::interval, now() + $4::interval,
                 CASE WHEN $5::text IS NULL THEN NULL ELSE now() - $5::interval END)`,
        [userId, name, r.seen ?? '1 minute', r.expires ?? '60 days', r.revoked ?? null],
      );
    }
  }
  const left = async () =>
    (await owner.query('SELECT token_hash FROM user_session ORDER BY token_hash')).rows.map(
      (r) => r.token_hash as string,
    );
  const purge = () => app.get(SessionService, { strict: false }).purgeEnded();

  it('removes each kind of ended session only after its retention period', async () => {
    await seed({
      'revoked-old': { revoked: '31 days' },
      'revoked-recent': { revoked: '29 days' },
      'expired-old': { expires: '-31 days', seen: '35 days' },
      'expired-recent': { expires: '-29 days', seen: '29 days' },
      'idle-old': { seen: '61 days' },
      'idle-recent': { seen: '59 days' },
      'idle-expired-but-kept': { seen: '40 days' }, // past the idle limit, inside retention
      'revoked-just-now': { revoked: '1 minute' },
    });
    const removed = await purge();
    expect(removed).toBe(3);
    const kept = await left();
    expect(kept).not.toContain('revoked-old');
    expect(kept).not.toContain('expired-old');
    expect(kept).not.toContain('idle-old');
    expect(kept).toEqual(
      expect.arrayContaining([
        'revoked-recent',
        'expired-recent',
        'idle-recent',
        'idle-expired-but-kept',
        'revoked-just-now',
      ]),
    );
  });

  it('keeps active sessions, and a purge leaves a working login untouched', async () => {
    await seed({ active: { seen: '2 days', expires: '80 days' } });
    const cookie = pair(find(await otpFlow('LOGIN'), 'km_session')!);
    expect(await purge()).toBe(0);
    expect(await left()).toContain('active');
    expect((await me(cookie)).status).toBe(200);
  });

  it('purges a session that is old for any one reason, even if the others look fine', async () => {
    await seed({
      'revoked-only': { revoked: '45 days', seen: '1 day', expires: '40 days' },
      'absolute-only': { expires: '-45 days', seen: '1 day' },
      'idle-only': { seen: '90 days', expires: '30 days' },
    });
    expect(await purge()).toBe(3);
    expect(await left()).toHaveLength(1); // only the signup session remains
  });
});

describe('client context helpers', () => {
  it.each([
    [UA, 'Chrome on Windows'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/126.0 Safari/537.36 Edg/126.0', 'Edge on Windows'],
    ['Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36', 'Chrome on Android'],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Safari/604.1',
      'Safari on iOS',
    ],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0', 'Firefox on Linux'],
    ['curl/8.0', 'Unknown device'],
    [undefined, 'Unknown device'],
  ])('describeDevice %s -> %s', (ua, label) => {
    expect(describeDevice(ua)).toBe(label);
  });

  it.each([
    ['203.0.113.77', '203.0.113.0/24'],
    ['::ffff:198.51.100.9', '198.51.100.0/24'],
    ['2001:db8:abcd:12::1', '2001:db8:abcd::/48'],
    ['2001:0db8::1', '2001:db8:0::/48'],
    ['::1', '0:0:0::/48'],
    ['not-an-ip', undefined],
    [undefined, undefined],
  ])('ipPrefix %s -> %s', (ip, expected) => {
    expect(ipPrefix(ip)).toBe(expected);
  });
});
