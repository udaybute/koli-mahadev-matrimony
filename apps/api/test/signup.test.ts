import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REDIS } from '../src/infra/redis/redis.module.js';
import { OtpService } from '../src/modules/auth/application/otp.service.js';
import type { ConsoleSmsProvider } from '../src/modules/auth/application/sms/console-sms.provider.js';
import { SMS_PROVIDER } from '../src/modules/auth/application/sms/sms-provider.js';
import { createTestApp } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

const KNOWN = '+919876543210';
const NEW = '+919876500001';

let app: NestExpressApplication;
let sms: ConsoleSmsProvider;
let otp: OtpService;
let redis: Redis;
let owner: pg.Client;

const clean = () =>
  owner.query(
    `DELETE FROM signup_session; DELETE FROM otp_challenge; DELETE FROM app_user WHERE mobile_enc = 'test'`,
  );

beforeAll(async () => {
  app = await createTestApp();
  sms = app.get(SMS_PROVIDER, { strict: false });
  otp = app.get(OtpService, { strict: false });
  redis = app.get(REDIS, { strict: false });
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
});
afterAll(async () => {
  await clean();
  await owner.end();
  await app.close();
});
beforeEach(async () => {
  await redis.flushdb();
  await clean();
  await owner.query(
    `INSERT INTO app_user (id, mobile_enc, mobile_hash, updated_at) VALUES (gen_random_uuid(), 'test', $1, now())`,
    [otp.mobileHash(KNOWN)],
  );
  sms.sent.length = 0;
});

const api = (path: string) => `/api/v1${path}`;
const setCookies = (res: request.Response) =>
  (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
const signupCookie = (res: request.Response) =>
  setCookies(res)
    .find((c) => c.startsWith('kmm_signup='))
    ?.split(';')[0];

/** Runs request + verify for a number and returns the verify response. */
async function verified(mobile: string, purpose: 'SIGNUP' | 'LOGIN' = 'SIGNUP') {
  await request(app.getHttpServer())
    .post(api('/auth/otp/request'))
    .send({ mobile, locale: 'mr', purpose, captchaToken: 'x' });
  const code = sms.sent.at(-1)?.code;
  return request(app.getHttpServer()).post(api('/auth/otp/verify')).send({ mobile, purpose, code });
}
const eligibility = (cookie: string | undefined, body: object) => {
  const r = request(app.getHttpServer()).post(api('/auth/signup/eligibility'));
  return (cookie ? r.set('Cookie', cookie) : r).send(body);
};

describe('signup session after OTP', () => {
  it('starts for a new number: HttpOnly cookie, outcome in the body, no token in the body', async () => {
    const res = await verified(NEW);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { outcome: 'SIGNUP' } });
    const cookie = setCookies(res).find((c) => c.startsWith('kmm_signup='));
    expect(cookie).toMatch(/^kmm_signup=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(JSON.stringify(res.body)).not.toContain(cookie?.split(';')[0]?.split('=')[1] ?? 'x');
  });

  it('stores the number encrypted and the token hashed', async () => {
    const res = await verified(NEW);
    const token = signupCookie(res)?.split('=')[1] ?? '';
    const { rows } = await owner.query('SELECT * FROM signup_session');
    expect(rows).toHaveLength(1);
    expect(rows[0].mobile_enc).not.toContain('9876500001');
    expect(rows[0].mobile_enc.length).toBeGreaterThan(20);
    expect(rows[0].token_hash).not.toBe(token);
    expect(rows[0].mobile_hash).toBe(otp.mobileHash(NEW));
    expect(rows[0].eligibility_answers).toBeNull();
    expect(rows[0].expires_at.getTime() - Date.now()).toBeGreaterThan(29 * 60_000);
  });

  it('does not start one for a number that already has an account', async () => {
    const res = await verified(KNOWN, 'LOGIN');
    expect(res.body).toEqual({ data: { outcome: 'LOGIN' } });
    expect(signupCookie(res)).toBeUndefined();
    const { rows } = await owner.query('SELECT count(*)::int AS n FROM signup_session');
    expect(rows[0].n).toBe(0);
  });

  it('keeps one live session per number', async () => {
    await verified(NEW);
    await owner.query(`UPDATE otp_challenge SET last_sent_at = last_sent_at - interval '1 minute'`);
    await verified(NEW);
    const { rows } = await owner.query('SELECT count(*)::int AS n FROM signup_session');
    expect(rows[0].n).toBe(1);
  });
});

describe('POST /auth/signup/eligibility', () => {
  const yes = { isAdult: true, isKoliMahadevMember: true };

  it('accepts two Yes answers and records them', async () => {
    const cookie = signupCookie(await verified(NEW));
    const res = await eligibility(cookie, yes);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { next: 'COMPLETE' } });
    const { rows } = await owner.query('SELECT eligibility_answers FROM signup_session');
    expect(rows[0].eligibility_answers).toEqual(yes);
  });

  it.each([
    ['not an adult', { isAdult: false, isKoliMahadevMember: true }],
    ['not a community member', { isAdult: true, isKoliMahadevMember: false }],
    ['neither', { isAdult: false, isKoliMahadevMember: false }],
  ])('ends the flow and stores nothing when %s', async (_name, answers) => {
    const cookie = signupCookie(await verified(NEW));
    const res = await eligibility(cookie, answers);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ELIGIBILITY_NOT_MET');
    // The cookie is cleared and the session is gone.
    expect(setCookies(res).find((c) => c.startsWith('kmm_signup='))).toMatch(
      /kmm_signup=;|Expires=Thu, 01 Jan 1970/,
    );
    expect((await owner.query('SELECT count(*)::int AS n FROM signup_session')).rows[0].n).toBe(0);
    expect((await owner.query('SELECT count(*)::int AS n FROM app_user')).rows[0].n).toBe(1); // only the pre-existing one
    // The same cookie no longer works.
    const again = await eligibility(cookie, yes);
    expect(again.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('requires a signup session', async () => {
    const none = await eligibility(undefined, yes);
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('UNAUTHENTICATED');
    const bogus = await eligibility('kmm_signup=not-a-real-token', yes);
    expect(bogus.status).toBe(401);
    expect(bogus.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('rejects an expired session (database clock)', async () => {
    const cookie = signupCookie(await verified(NEW));
    await owner.query(`UPDATE signup_session SET expires_at = now() - interval '1 minute'`);
    const res = await eligibility(cookie, yes);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
  });

  it.each([
    ['missing field', { isAdult: true }],
    ['string instead of boolean', { isAdult: 'yes', isKoliMahadevMember: true }],
  ])('rejects %s with 422 VALIDATION_FAILED', async (_name, body) => {
    const cookie = signupCookie(await verified(NEW));
    const res = await eligibility(cookie, body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('GET /legal/consents/current', () => {
  it('lists the current version of every consent type in every locale', async () => {
    const res = await request(app.getHttpServer()).get(api('/legal/consents/current'));
    expect(res.status).toBe(200);
    const list = res.body.data.consents as { type: string; locale: string; version: number }[];
    expect(list).toHaveLength(12);
    for (const type of ['TERMS', 'PRIVACY', 'COMMUNITY_DECLARATION', 'AGE_DECLARATION']) {
      expect(
        list
          .filter((c) => c.type === type)
          .map((c) => c.locale)
          .sort(),
      ).toEqual(['en', 'hi', 'mr']);
    }
  });

  it('serves the newest effective version and ignores future ones', async () => {
    await owner.query(
      `INSERT INTO consent_version (id, type, locale, version, content_hash, effective_at) VALUES
       (gen_random_uuid(), 'TERMS', 'en', 2, 'signup-test-v2', now() - interval '1 hour'),
       (gen_random_uuid(), 'TERMS', 'en', 3, 'signup-test-v3', now() + interval '1 day')`,
    );
    try {
      const res = await request(app.getHttpServer()).get(api('/legal/consents/current'));
      const terms = res.body.data.consents.find(
        (c: { type: string; locale: string }) => c.type === 'TERMS' && c.locale === 'en',
      );
      expect(terms.version).toBe(2);
    } finally {
      await owner.query(`DELETE FROM consent_version WHERE content_hash LIKE 'signup-test-%'`);
    }
  });
});
