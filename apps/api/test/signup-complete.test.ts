import { randomUUID } from 'node:crypto';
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

const NEW = '+919876500001';
const api = (path: string) => `/api/v1${path}`;

let app: NestExpressApplication;
let sms: ConsoleSmsProvider;
let otp: OtpService;
let redis: Redis;
let owner: pg.Client;
let consentIds: Record<string, Record<string, string>>; // type -> locale -> id

const clean = () =>
  owner.query(`
    DELETE FROM consent_record; DELETE FROM profile; DELETE FROM signup_session;
    DELETE FROM otp_challenge; DELETE FROM idempotency_key; DELETE FROM app_user;`);

beforeAll(async () => {
  app = await createTestApp();
  sms = app.get(SMS_PROVIDER, { strict: false });
  otp = app.get(OtpService, { strict: false });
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

/** OTP request + verify (+ optional eligibility). Returns the signup cookie. */
async function signupCookie(opts: { eligible?: boolean; mobile?: string } = {}): Promise<string> {
  const mobile = opts.mobile ?? NEW;
  const server = app.getHttpServer();
  await request(server)
    .post(api('/auth/otp/request'))
    .send({ mobile, locale: 'mr', purpose: 'SIGNUP', captchaToken: 'x' });
  const verify = await request(server)
    .post(api('/auth/otp/verify'))
    .send({ mobile, purpose: 'SIGNUP', code: sms.sent.at(-1)?.code });
  const cookie = (verify.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('kmm_signup='))
    ?.split(';')[0];
  if (!cookie) throw new Error('no signup cookie');
  if (opts.eligible !== false) {
    await request(server)
      .post(api('/auth/signup/eligibility'))
      .set('Cookie', cookie)
      .send({ isAdult: true, isKoliMahadevMember: true });
  }
  return cookie;
}

const goodBody = (locale: 'en' | 'mr' | 'hi' = 'mr') => ({
  createdFor: 'DAUGHTER',
  locale,
  consents: [
    { consentVersionId: consentIds.TERMS?.[locale] },
    { consentVersionId: consentIds.PRIVACY?.[locale] },
  ],
});
const complete = (cookie: string | undefined, body: object, key: string | null = randomUUID()) => {
  let r = request(app.getHttpServer()).post(api('/auth/signup/complete'));
  if (cookie) r = r.set('Cookie', cookie);
  if (key) r = r.set('Idempotency-Key', key);
  return r.send(body);
};
const count = async (table: string) =>
  (await owner.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n as number;

const signupSetCookie = (res: request.Response) =>
  (res.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) =>
    c.startsWith('kmm_signup='),
  );
const clearsSignupCookie = (res: request.Response) =>
  /kmm_signup=;|Expires=Thu, 01 Jan 1970/.test(signupSetCookie(res) ?? '');

describe('POST /auth/signup/complete', () => {
  it('creates the account, draft profile and all four consent records', async () => {
    const cookie = await signupCookie();
    const res = await complete(cookie, goodBody('hi'));
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ data: { created: true } });

    const user = (await owner.query('SELECT * FROM app_user')).rows[0];
    expect(user).toMatchObject({
      status: 'ACTIVE',
      locale: 'hi',
      mobile_hash: otp.mobileHash(NEW),
    });
    expect(user.mobile_enc).not.toContain('9876500001');
    expect(Math.abs(user.mobile_verified_at.getTime() - Date.now())).toBeLessThan(60_000);

    const profile = (await owner.query('SELECT * FROM profile')).rows[0];
    expect(profile).toMatchObject({
      user_id: user.id,
      created_for: 'DAUGHTER',
      publication_status: 'DRAFT',
    });

    const consents = (
      await owner.query(`
        SELECT v.type, v.locale, r.source, r.ip_hash
        FROM consent_record r JOIN consent_version v ON v.id = r.consent_version_id
        ORDER BY v.type`)
    ).rows;
    expect(consents.map((c) => c.type).sort()).toEqual([
      'AGE_DECLARATION',
      'COMMUNITY_DECLARATION',
      'PRIVACY',
      'TERMS',
    ]);
    expect(consents.every((c) => c.source === 'signup' && c.locale === 'hi')).toBe(true);
    expect(consents[0].ip_hash).toMatch(/^[0-9a-f]{64}$/);

    expect(await count('signup_session')).toBe(0);
    const cleared = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('kmm_signup='),
    );
    expect(cleared).toMatch(/kmm_signup=;|Expires=Thu, 01 Jan 1970/);
  });

  it('makes the number a known account afterwards', async () => {
    await complete(await signupCookie(), goodBody());
    await owner.query(`UPDATE otp_challenge SET last_sent_at = last_sent_at - interval '1 minute'`);
    await request(app.getHttpServer())
      .post(api('/auth/otp/request'))
      .send({ mobile: NEW, locale: 'mr', purpose: 'LOGIN', captchaToken: 'x' });
    const verify = await request(app.getHttpServer())
      .post(api('/auth/otp/verify'))
      .send({ mobile: NEW, purpose: 'LOGIN', code: sms.sent.at(-1)?.code });
    expect(verify.body).toEqual({ data: { outcome: 'LOGIN' } });
  });

  it('requires Terms and Privacy to be sent explicitly, and creates nothing otherwise', async () => {
    const cookie = await signupCookie();
    const onlyTerms = { ...goodBody(), consents: [goodBody().consents[0]] };
    let res = await complete(cookie, onlyTerms);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CONSENT_REQUIRED');
    expect(res.body.error.details).toEqual({ missing: ['PRIVACY'] });

    res = await complete(cookie, { ...goodBody(), consents: [] });
    expect(res.body.error.code).toBe('CONSENT_REQUIRED');
    expect(res.body.error.details).toEqual({ missing: ['TERMS', 'PRIVACY'] });

    expect(await count('app_user')).toBe(0);
    expect(await count('profile')).toBe(0);
    expect(await count('consent_record')).toBe(0);
    expect(await count('signup_session')).toBe(1); // can still fix the form and retry
  });

  it.each([
    ['an unknown consent version', () => [{ consentVersionId: randomUUID() }]],
    [
      'a declaration sent as a consent',
      () => [{ consentVersionId: consentIds.AGE_DECLARATION?.mr }],
    ],
    [
      'the same type twice',
      () => [
        { consentVersionId: consentIds.TERMS?.mr },
        { consentVersionId: consentIds.TERMS?.en },
        { consentVersionId: consentIds.PRIVACY?.mr },
      ],
    ],
  ])('rejects %s with 422 VALIDATION_FAILED', async (_name, consents) => {
    const res = await complete(await signupCookie(), { ...goodBody(), consents: consents() });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(await count('app_user')).toBe(0);
  });

  it('requires the eligibility step first', async () => {
    const res = await complete(await signupCookie({ eligible: false }), goodBody());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ELIGIBILITY_REQUIRED');
    expect(await count('app_user')).toBe(0);
  });

  it('requires a signup session', async () => {
    expect((await complete(undefined, goodBody())).body.error.code).toBe('UNAUTHENTICATED');
    expect((await complete('kmm_signup=bogus', goodBody())).body.error.code).toBe(
      'SESSION_EXPIRED',
    );
  });

  it('rejects an invalid body', async () => {
    const cookie = await signupCookie();
    const res = await complete(cookie, { ...goodBody(), createdFor: 'COUSIN' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('idempotency', () => {
  it('requires a well-formed Idempotency-Key', async () => {
    const cookie = await signupCookie();
    expect((await complete(cookie, goodBody(), null)).body.error.code).toBe(
      'IDEMPOTENCY_KEY_REQUIRED',
    );
    const bad = await complete(cookie, goodBody(), 'not-a-uuid');
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('replays the stored answer for the same key and body, even though the session is spent', async () => {
    const cookie = await signupCookie();
    const key = randomUUID();
    const first = await complete(cookie, goodBody(), key);
    const second = await complete(cookie, goodBody(), key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(await count('app_user')).toBe(1);
    expect(await count('consent_record')).toBe(4);
  });

  it('rejects the same key with a different body', async () => {
    const cookie = await signupCookie();
    const key = randomUUID();
    await complete(cookie, goodBody(), key);
    const res = await complete(cookie, { ...goodBody(), createdFor: 'SON' }, key);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('lets a failed attempt be retried with the same key', async () => {
    const cookie = await signupCookie();
    const key = randomUUID();
    const bad = await complete(cookie, { ...goodBody(), consents: [] }, key);
    expect(bad.body.error.code).toBe('CONSENT_REQUIRED');
    // Different body, same key: allowed because the failed attempt stored nothing.
    const retry = await complete(cookie, goodBody(), key);
    expect(retry.status).toBe(201);
  });
});

describe('integrity', () => {
  it('creates exactly one account when submitted twice at once with different keys', async () => {
    const cookie = await signupCookie();
    const results = await Promise.all([
      complete(cookie, goodBody()),
      complete(cookie, goodBody()),
      complete(cookie, goodBody()),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    for (const r of results.filter((x) => x.status !== 201)) {
      expect(['SESSION_EXPIRED', 'CONFLICT']).toContain(r.body.error.code);
    }
    expect(await count('app_user')).toBe(1);
    expect(await count('profile')).toBe(1);
    expect(await count('consent_record')).toBe(4);
  });

  it('rolls everything back if any step fails (single transaction)', async () => {
    const cookie = await signupCookie();
    await owner.query('ALTER TABLE consent_record ADD CONSTRAINT test_always_fail CHECK (false)');
    try {
      const res = await complete(cookie, goodBody());
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL');
      expect(await count('app_user')).toBe(0);
      expect(await count('profile')).toBe(0);
      expect(await count('consent_record')).toBe(0);
      expect(await count('signup_session')).toBe(1); // the session was not consumed either
    } finally {
      await owner.query('ALTER TABLE consent_record DROP CONSTRAINT test_always_fail');
    }
    // And the member can simply try again.
    expect((await complete(cookie, goodBody())).status).toBe(201);
  });

  it('answers CONFLICT if the number got an account in the meantime', async () => {
    const cookie = await signupCookie();
    await owner.query(
      `INSERT INTO app_user (id, mobile_enc, mobile_hash, updated_at) VALUES (gen_random_uuid(), 'x', $1, now())`,
      [otp.mobileHash(NEW)],
    );
    const res = await complete(cookie, goodBody());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(await count('profile')).toBe(0);
  });
});

describe('consent languages and duplicates', () => {
  const ids = (terms: string, privacy: string) => [
    { consentVersionId: consentIds.TERMS?.[terms] },
    { consentVersionId: consentIds.PRIVACY?.[privacy] },
  ];

  async function expectRejectedAndRetryable(consents: object[]) {
    const cookie = await signupCookie();
    const res = await complete(cookie, { ...goodBody('mr'), consents });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.fields).toEqual([
      { path: 'consents', code: 'invalid_consent_version' },
    ]);
    expect(await count('app_user')).toBe(0);
    expect(await count('profile')).toBe(0);
    expect(await count('consent_record')).toBe(0);
    expect(await count('signup_session')).toBe(1); // untouched: the member can fix the form
    expect(signupSetCookie(res)).toBeUndefined(); // and keeps the cookie
    expect((await complete(cookie, goodBody('mr'))).status).toBe(201);
  }

  it('rejects a Marathi signup that sends English Terms', async () => {
    await expectRejectedAndRetryable(ids('en', 'mr'));
  });

  it('rejects a Marathi signup that sends Hindi Privacy', async () => {
    await expectRejectedAndRetryable(ids('mr', 'hi'));
  });

  it('rejects both documents in another language (not CONSENT_REQUIRED)', async () => {
    await expectRejectedAndRetryable(ids('en', 'en'));
  });

  it('still answers CONSENT_REQUIRED when a document is simply missing', async () => {
    const cookie = await signupCookie();
    const res = await complete(cookie, { ...goodBody('mr'), consents: [ids('mr', 'mr')[0]] });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CONSENT_REQUIRED');
    expect(res.body.error.details).toEqual({ missing: ['PRIVACY'] });
  });

  it.each([
    ['Terms twice with the identical id', () => [...ids('mr', 'mr'), ids('mr', 'mr')[0]]],
    ['Privacy twice with the identical id', () => [...ids('mr', 'mr'), ids('mr', 'mr')[1]]],
    ['only Terms, twice (not CONSENT_REQUIRED)', () => [ids('mr', 'mr')[0], ids('mr', 'mr')[0]]],
  ])('rejects %s', async (_name, build) => {
    await expectRejectedAndRetryable(build() as object[]);
  });

  it('accepts a Marathi signup with all valid Marathi versions and records only Marathi texts', async () => {
    const res = await complete(await signupCookie(), {
      ...goodBody('mr'),
      consents: ids('mr', 'mr'),
    });
    expect(res.status).toBe(201);
    const rows = (
      await owner.query(
        `SELECT v.id, v.type, v.locale FROM consent_record r
         JOIN consent_version v ON v.id = r.consent_version_id`,
      )
    ).rows;
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.locale === 'mr')).toBe(true);
    expect(rows.map((r) => r.id).sort()).toEqual(
      [
        consentIds.TERMS?.mr,
        consentIds.PRIVACY?.mr,
        consentIds.COMMUNITY_DECLARATION?.mr,
        consentIds.AGE_DECLARATION?.mr,
      ].sort(),
    );
    expect((await owner.query('SELECT locale FROM app_user')).rows[0].locale).toBe('mr');
  });
});

describe('signup cookie cleanup', () => {
  it('clears the stale cookie when the number was taken and the session is consumed', async () => {
    const cookie = await signupCookie();
    await owner.query(
      `INSERT INTO app_user (id, mobile_enc, mobile_hash, updated_at) VALUES (gen_random_uuid(), 'x', $1, now())`,
      [otp.mobileHash(NEW)],
    );
    const res = await complete(cookie, goodBody());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(await count('signup_session')).toBe(0); // consumed
    expect(clearsSignupCookie(res)).toBe(true);
  });

  it('clears the cookie when the session is already gone or expired', async () => {
    const cookie = await signupCookie();
    await owner.query(`UPDATE signup_session SET expires_at = now() - interval '1 minute'`);
    const res = await complete(cookie, goodBody());
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
    expect(clearsSignupCookie(res)).toBe(true);
  });

  it('clears the cookie for every loser of a simultaneous submission', async () => {
    const cookie = await signupCookie();
    const results = await Promise.all([
      complete(cookie, goodBody()),
      complete(cookie, goodBody()),
      complete(cookie, goodBody()),
    ]);
    const losers = results.filter((r) => r.status !== 201);
    expect(losers.length).toBeGreaterThan(0);
    for (const r of losers) expect(clearsSignupCookie(r)).toBe(true);
  });

  it('keeps the cookie for fixable errors', async () => {
    const cookie = await signupCookie();
    const missing = await complete(cookie, { ...goodBody(), consents: [] });
    expect(missing.body.error.code).toBe('CONSENT_REQUIRED');
    expect(signupSetCookie(missing)).toBeUndefined();
    const noKey = await complete(cookie, goodBody(), null);
    expect(noKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(signupSetCookie(noKey)).toBeUndefined();
  });

  it('still clears the cookie on an idempotent replay', async () => {
    const cookie = await signupCookie();
    const key = randomUUID();
    await complete(cookie, goodBody(), key);
    const replay = await complete(cookie, goodBody(), key);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(clearsSignupCookie(replay)).toBe(true);
  });
});
