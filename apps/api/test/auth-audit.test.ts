import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REDIS } from '../src/infra/redis/redis.module.js';
import type { ConsoleSmsProvider } from '../src/modules/auth/application/sms/console-sms.provider.js';
import { SMS_PROVIDER } from '../src/modules/auth/application/sms/sms-provider.js';
import { createTestApp } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

const ALICE = '+919876500031';
const BOB = '+919876500032';
const GHOST = '+919876500039'; // never signs up
const WEB = 'http://localhost:3000';
const api = (path: string) => `/api/v1${path}`;

let app: NestExpressApplication;
let sms: ConsoleSmsProvider;
let redis: Redis;
let owner: pg.Client;
let consentIds: Record<string, Record<string, string>>;
let t0: Date; // the audit log is append-only, so each test only looks at rows newer than this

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
  t0 = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
});

interface AuditRow {
  at: Date;
  actor_type: string;
  actor_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  outcome: string;
  reason: string | null;
  before: unknown;
  after: unknown;
  ip_prefix: string | null;
  request_id: string | null;
}
const auditRows = async (action?: string): Promise<AuditRow[]> =>
  (
    await owner.query(
      `SELECT * FROM audit_log WHERE at >= $1 AND ($2::text IS NULL OR action = $2) ORDER BY at, id`,
      [t0, action ?? null],
    )
  ).rows;

const cookieOf = (res: request.Response, name: string) =>
  ((res.headers['set-cookie'] as unknown as string[] | undefined) ?? []).find((c) =>
    c.startsWith(`${name}=`),
  );
const pair = (c: string) => c.split(';')[0]!;

async function otp(mobile: string, purpose: 'SIGNUP' | 'LOGIN', requestId = randomUUID()) {
  await owner.query('DELETE FROM otp_challenge');
  await redis.flushdb();
  const server = app.getHttpServer();
  await request(server)
    .post(api('/auth/otp/request'))
    .send({ mobile, locale: 'en', purpose, captchaToken: 'x' });
  return request(server)
    .post(api('/auth/otp/verify'))
    .set('X-Request-Id', requestId)
    .send({ mobile, purpose, code: sms.sent.at(-1)?.code });
}

const signupBody = () => ({
  createdFor: 'DAUGHTER',
  locale: 'hi',
  consents: [
    { consentVersionId: consentIds.TERMS?.hi },
    { consentVersionId: consentIds.PRIVACY?.hi },
  ],
});
async function signUp(mobile: string, requestId = randomUUID()) {
  const verify = await otp(mobile, 'SIGNUP');
  const signupCookie = pair(cookieOf(verify, 'kmm_signup')!);
  const server = app.getHttpServer();
  await request(server)
    .post(api('/auth/signup/eligibility'))
    .set('Cookie', signupCookie)
    .send({ isAdult: true, isKoliMahadevMember: true });
  return request(server)
    .post(api('/auth/signup/complete'))
    .set('Cookie', signupCookie)
    .set('Idempotency-Key', randomUUID())
    .set('X-Request-Id', requestId)
    .send(signupBody());
}
const sessionCookie = (res: request.Response) => pair(cookieOf(res, 'km_session')!);

const csrfFor = async (cookie: string): Promise<string> =>
  (await request(app.getHttpServer()).get(api('/me/session')).set('Cookie', cookie)).body.data
    .csrfToken;
async function send(
  method: 'post' | 'delete',
  path: string,
  cookie: string,
  requestId = randomUUID(),
) {
  const server = request(app.getHttpServer());
  return (method === 'post' ? server.post(api(path)) : server.delete(api(path)))
    .set('Cookie', cookie)
    .set('Origin', WEB)
    .set('X-CSRF-Token', await csrfFor(cookie))
    .set('X-Request-Id', requestId);
}
const userId = async (): Promise<string> =>
  (await owner.query('SELECT id FROM app_user ORDER BY created_at LIMIT 1')).rows[0].id;
const sessionIds = async (): Promise<string[]> =>
  (await owner.query('SELECT id FROM user_session ORDER BY created_at')).rows.map((r) => r.id);

describe('signup', () => {
  it('writes SIGNUP_COMPLETED with the member, a coarse network prefix and the request id', async () => {
    const requestId = randomUUID();
    const res = await signUp(ALICE, requestId);
    expect(res.status).toBe(201);
    const rows = await auditRows('SIGNUP_COMPLETED');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_type: 'MEMBER',
      actor_id: await userId(),
      entity_type: 'User',
      entity_id: await userId(),
      outcome: 'OK',
      ip_prefix: '127.0.0.0/24',
      request_id: requestId,
      after: { createdFor: 'DAUGHTER', locale: 'hi' },
    });
  });

  it('is part of the signup transaction: if the audit row cannot be written, no account exists', async () => {
    const verify = await otp(ALICE, 'SIGNUP');
    const signupCookie = pair(cookieOf(verify, 'kmm_signup')!);
    const server = app.getHttpServer();
    await request(server)
      .post(api('/auth/signup/eligibility'))
      .set('Cookie', signupCookie)
      .send({ isAdult: true, isKoliMahadevMember: true });
    await owner.query(
      `ALTER TABLE audit_log ADD CONSTRAINT zz_block CHECK (action <> 'SIGNUP_COMPLETED') NOT VALID`,
    );
    try {
      const res = await request(server)
        .post(api('/auth/signup/complete'))
        .set('Cookie', signupCookie)
        .set('Idempotency-Key', randomUUID())
        .send(signupBody());
      expect(res.status).toBe(500);
      expect(cookieOf(res, 'km_session')).toBeUndefined();
    } finally {
      await owner.query('ALTER TABLE audit_log DROP CONSTRAINT zz_block');
    }
    for (const t of ['app_user', 'profile', 'consent_record', 'user_session']) {
      expect((await owner.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n).toBe(0);
    }
    expect(await auditRows('SIGNUP_COMPLETED')).toHaveLength(0);
  });

  it('leaves no audit row behind when the signup rolls back for another reason', async () => {
    const verify = await otp(ALICE, 'SIGNUP');
    const signupCookie = pair(cookieOf(verify, 'kmm_signup')!);
    const server = app.getHttpServer();
    await request(server)
      .post(api('/auth/signup/eligibility'))
      .set('Cookie', signupCookie)
      .send({ isAdult: true, isKoliMahadevMember: true });
    // Fails the last statement of the transaction, after the audit row has been written.
    await owner.query('ALTER TABLE consent_record ADD CONSTRAINT zz_block CHECK (false) NOT VALID');
    try {
      const res = await request(server)
        .post(api('/auth/signup/complete'))
        .set('Cookie', signupCookie)
        .set('Idempotency-Key', randomUUID())
        .send(signupBody());
      expect(res.status).toBe(500);
    } finally {
      await owner.query('ALTER TABLE consent_record DROP CONSTRAINT zz_block');
    }
    expect((await owner.query('SELECT count(*)::int AS n FROM app_user')).rows[0].n).toBe(0);
    expect(await auditRows('SIGNUP_COMPLETED')).toHaveLength(0);
  });

  it('a signup that fails validation or is replayed writes no (extra) audit row', async () => {
    const verify = await otp(ALICE, 'SIGNUP');
    const signupCookie = pair(cookieOf(verify, 'kmm_signup')!);
    const server = app.getHttpServer();
    await request(server)
      .post(api('/auth/signup/eligibility'))
      .set('Cookie', signupCookie)
      .send({ isAdult: true, isKoliMahadevMember: true });
    const bad = await request(server)
      .post(api('/auth/signup/complete'))
      .set('Cookie', signupCookie)
      .set('Idempotency-Key', randomUUID())
      .send({ ...signupBody(), consents: [] });
    expect(bad.status).not.toBe(201);
    expect(await auditRows('SIGNUP_COMPLETED')).toHaveLength(0);

    const key = randomUUID();
    const send2 = () =>
      request(server)
        .post(api('/auth/signup/complete'))
        .set('Cookie', signupCookie)
        .set('Idempotency-Key', key)
        .send(signupBody());
    expect((await send2()).status).toBe(201);
    expect((await send2()).headers['idempotent-replayed']).toBe('true');
    expect(await auditRows('SIGNUP_COMPLETED')).toHaveLength(1);
  });
});

describe('login', () => {
  it('writes LOGIN_SUCCEEDED naming the new session', async () => {
    await signUp(ALICE);
    const requestId = randomUUID();
    const res = await otp(ALICE, 'LOGIN', requestId);
    expect(res.body).toEqual({ data: { outcome: 'LOGIN' } });
    const rows = await auditRows('LOGIN_SUCCEEDED');
    expect(rows).toHaveLength(1);
    const newest = (
      await owner.query('SELECT id FROM user_session ORDER BY created_at DESC LIMIT 1')
    ).rows[0].id;
    expect(rows[0]).toMatchObject({
      actor_type: 'MEMBER',
      actor_id: await userId(),
      entity_type: 'Session',
      entity_id: newest,
      outcome: 'OK',
      request_id: requestId,
      ip_prefix: '127.0.0.0/24',
    });
  });

  it('a signup-outcome verify (no account yet) is not a login', async () => {
    await otp(GHOST, 'SIGNUP');
    expect(await auditRows('LOGIN_SUCCEEDED')).toHaveLength(0);
  });

  it('writes LOGIN_FAILED for a wrong code: with the member id if the number has an account', async () => {
    await signUp(ALICE);
    const server = app.getHttpServer();
    await owner.query('DELETE FROM otp_challenge');
    await redis.flushdb();
    await request(server)
      .post(api('/auth/otp/request'))
      .send({ mobile: ALICE, locale: 'en', purpose: 'LOGIN', captchaToken: 'x' });
    const requestId = randomUUID();
    const res = await request(server)
      .post(api('/auth/otp/verify'))
      .set('X-Request-Id', requestId)
      .send({ mobile: ALICE, purpose: 'LOGIN', code: '000000' });
    expect(res.status).toBe(400);
    const rows = await auditRows('LOGIN_FAILED');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_type: 'ANONYMOUS',
      actor_id: null,
      entity_type: 'User',
      entity_id: await userId(),
      outcome: 'FAILED',
      reason: 'OTP_INVALID',
      request_id: requestId,
      ip_prefix: '127.0.0.0/24',
    });
    // Signing up does not count as a login.
    expect(await auditRows('LOGIN_SUCCEEDED')).toHaveLength(0);
  });

  it('records an unknown number the same way, without any account reference', async () => {
    const server = app.getHttpServer();
    await request(server)
      .post(api('/auth/otp/request'))
      .send({ mobile: GHOST, locale: 'en', purpose: 'LOGIN', captchaToken: 'x' });
    const res = await request(server)
      .post(api('/auth/otp/verify'))
      .send({ mobile: GHOST, purpose: 'LOGIN', code: '123456' });
    expect(res.status).toBe(400);
    const rows = await auditRows('LOGIN_FAILED');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_type: 'ANONYMOUS',
      entity_type: null,
      entity_id: null,
      reason: 'OTP_INVALID',
    });
  });

  it('records one row per failed attempt with the reason, and SIGNUP failures under their own action', async () => {
    await signUp(ALICE);
    const server = app.getHttpServer();
    await owner.query('DELETE FROM otp_challenge');
    await redis.flushdb();
    await request(server)
      .post(api('/auth/otp/request'))
      .send({ mobile: ALICE, locale: 'en', purpose: 'LOGIN', captchaToken: 'x' });
    const reasons: string[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await request(server)
        .post(api('/auth/otp/verify'))
        .send({ mobile: ALICE, purpose: 'LOGIN', code: '000000' });
      reasons.push(res.body.error.code);
    }
    const rows = await auditRows('LOGIN_FAILED');
    expect(rows.map((r) => r.reason)).toEqual(reasons);
    expect(new Set(reasons)).toContain('OTP_TOO_MANY_ATTEMPTS');
    expect(reasons.every((r) => r.startsWith('OTP_'))).toBe(true);

    await owner.query('DELETE FROM otp_challenge');
    await redis.flushdb();
    await request(server)
      .post(api('/auth/otp/request'))
      .send({ mobile: BOB, locale: 'en', purpose: 'SIGNUP', captchaToken: 'x' });
    await request(server)
      .post(api('/auth/otp/verify'))
      .send({ mobile: BOB, purpose: 'SIGNUP', code: '000000' });
    expect(await auditRows('SIGNUP_OTP_FAILED')).toHaveLength(1);
    expect(await auditRows('LOGIN_FAILED')).toHaveLength(rows.length);
  });

  it('a request that fails validation (not an OTP failure) writes nothing', async () => {
    const res = await request(app.getHttpServer())
      .post(api('/auth/otp/verify'))
      .send({ mobile: ALICE, purpose: 'LOGIN', code: 'abc' });
    expect(res.status).toBe(422);
    expect(await auditRows()).toHaveLength(0);
  });
});

describe('logout and session management', () => {
  it('LOGOUT names the ended session', async () => {
    const cookie = sessionCookie(await signUp(ALICE));
    const requestId = randomUUID();
    expect((await send('post', '/auth/logout', cookie, requestId)).status).toBe(200);
    const rows = await auditRows('LOGOUT');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_type: 'MEMBER',
      actor_id: await userId(),
      entity_type: 'Session',
      entity_id: (await sessionIds())[0],
      outcome: 'OK',
      request_id: requestId,
    });
  });

  it("SESSION_REVOKED names the target, and says whether it was the caller's own", async () => {
    await signUp(ALICE);
    const laptop = sessionCookie(await otp(ALICE, 'LOGIN'));
    const [phoneId, laptopId] = await sessionIds();
    expect((await send('delete', `/me/sessions/${phoneId}`, laptop)).status).toBe(200);
    expect((await send('delete', `/me/sessions/${laptopId}`, laptop)).status).toBe(200);
    const rows = await auditRows('SESSION_REVOKED');
    expect(rows.map((r) => [r.entity_id, r.after])).toEqual([
      [phoneId, { ownSession: false }],
      [laptopId, { ownSession: true }],
    ]);
    expect(rows.every((r) => r.actor_id === rows[0]?.actor_id && r.outcome === 'OK')).toBe(true);
  });

  it('OTHER_SESSIONS_REVOKED records the count and the kept session, and nothing when there was nobody to revoke', async () => {
    await signUp(ALICE);
    await otp(ALICE, 'LOGIN');
    const third = sessionCookie(await otp(ALICE, 'LOGIN'));
    const kept = (await sessionIds())[2];
    expect((await send('post', '/me/sessions/revoke-others', third)).body.data).toEqual({
      revoked: 2,
    });
    expect((await send('post', '/me/sessions/revoke-others', third)).body.data).toEqual({
      revoked: 0,
    });
    const rows = await auditRows('OTHER_SESSIONS_REVOKED');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity_id: kept, after: { revokedCount: 2 }, outcome: 'OK' });
  });

  it('refused or failed requests are not audited as successes', async () => {
    await signUp(ALICE);
    const bobCookie = sessionCookie(await signUp(BOB));
    const aliceSessionId = (await sessionIds())[0];
    const server = app.getHttpServer();
    // 404 (someone else's session), CSRF failure, and a logout without a login.
    expect((await send('delete', `/me/sessions/${aliceSessionId}`, bobCookie)).status).toBe(404);
    const noCsrf = await request(server)
      .post(api('/auth/logout'))
      .set('Cookie', bobCookie)
      .set('Origin', WEB);
    expect(noCsrf.status).toBe(403);
    expect((await request(server).post(api('/auth/logout')).set('Origin', WEB)).status).toBe(401);
    for (const a of ['LOGOUT', 'SESSION_REVOKED', 'OTHER_SESSIONS_REVOKED']) {
      expect(await auditRows(a)).toHaveLength(0);
    }
  });
});

describe('what never reaches the audit log', () => {
  it('holds no OTP, mobile number, session token, CSRF token, signup token or full IP address', async () => {
    const secrets: string[] = [];
    const watch = async (res: request.Response) => {
      for (const name of ['km_session', 'kmm_signup']) {
        const c = cookieOf(res, name);
        const value = c ? pair(c).split('=')[1] : undefined;
        if (value) secrets.push(value); // a cleared cookie has no value
      }
    };

    // A full journey: signup, login (good and bad), CSRF-protected actions, logout.
    const signupRes = await signUp(ALICE);
    await watch(signupRes);
    const laptop = await otp(ALICE, 'LOGIN');
    await watch(laptop);
    secrets.push(...sms.sent.map((m) => m.code).filter(Boolean));
    const cookie = sessionCookie(laptop);
    secrets.push(await csrfFor(cookie), await csrfFor(sessionCookie(signupRes)));
    await request(app.getHttpServer())
      .post(api('/auth/otp/verify'))
      .send({ mobile: ALICE, purpose: 'LOGIN', code: '654321' });
    secrets.push('654321');
    await send('post', '/me/sessions/revoke-others', cookie);
    await send('post', '/auth/logout', cookie);

    const all = JSON.stringify(await auditRows());
    expect(JSON.parse(all).length).toBeGreaterThanOrEqual(5);
    const forbidden = [
      ...secrets,
      ALICE,
      ALICE.slice(3), // the national number
      '127.0.0.1', // the full address (only the /24 prefix is allowed)
      '::ffff:',
    ];
    for (const s of forbidden) {
      expect(
        all,
        `audit log must not contain ${s.length > 12 ? s.slice(0, 6) + '…' : s}`,
      ).not.toContain(s);
    }
    expect(secrets.length).toBeGreaterThan(5); // the scan is not vacuous
  });
});

describe('a failing audit table never blocks the member (except at signup)', () => {
  const block = (actions: string[]) =>
    owner.query(
      `ALTER TABLE audit_log ADD CONSTRAINT zz_block CHECK (action <> ALL (ARRAY['${actions.join("','")}'])) NOT VALID`,
    );
  const unblock = () => owner.query('ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS zz_block');

  it('login and logout still work, and the session change is not undone', async () => {
    await signUp(ALICE);
    await block(['LOGIN_SUCCEEDED', 'LOGOUT']);
    try {
      const login = await otp(ALICE, 'LOGIN');
      expect(login.status).toBe(200);
      const cookie = sessionCookie(login);
      expect(
        (await request(app.getHttpServer()).get(api('/me/session')).set('Cookie', cookie)).status,
      ).toBe(200);
      const out = await send('post', '/auth/logout', cookie);
      expect(out.status).toBe(200);
      expect(
        (await request(app.getHttpServer()).get(api('/me/session')).set('Cookie', cookie)).status,
      ).toBe(401);
    } finally {
      await unblock();
    }
    expect(await auditRows('LOGOUT')).toHaveLength(0); // the loss is real, and it was logged loudly
  });
});
