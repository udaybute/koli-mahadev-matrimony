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
const UNKNOWN = '+919876500001';

let app: NestExpressApplication;
let sms: ConsoleSmsProvider;
let otp: OtpService;
let redis: Redis;
let owner: pg.Client;

beforeAll(async () => {
  app = await createTestApp();
  sms = app.get(SMS_PROVIDER, { strict: false });
  otp = app.get(OtpService, { strict: false });
  redis = app.get(REDIS, { strict: false });
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
});
afterAll(async () => {
  await owner.query(`DELETE FROM otp_challenge; DELETE FROM app_user WHERE mobile_enc = 'test'`);
  await owner.end();
  await app.close();
});
beforeEach(async () => {
  await redis.flushdb();
  await owner.query(`DELETE FROM otp_challenge; DELETE FROM app_user WHERE mobile_enc = 'test'`);
  await owner.query(
    `INSERT INTO app_user (id, mobile_enc, mobile_hash, updated_at) VALUES (gen_random_uuid(), 'test', $1, now())`,
    [otp.mobileHash(KNOWN)],
  );
  sms.sent.length = 0;
});

const post = (path: string, body: unknown) =>
  request(app.getHttpServer())
    .post(`/api/v1/auth/otp/${path}`)
    .send(body as object);
const reqOtp = (mobile: string, purpose = 'LOGIN') =>
  post('request', { mobile, locale: 'mr', purpose });

describe('POST /auth/otp/request', () => {
  it('answers 200 with the resend delay and sends an SMS for a known number', async () => {
    const res = await reqOtp(KNOWN);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { resendAfterSeconds: 30 } });
    expect(sms.sent).toHaveLength(1);
    expect(sms.sent[0]).toMatchObject({ to: KNOWN, locale: 'mr' });
  });

  it('answers identically for an unknown number on LOGIN, without sending an SMS', async () => {
    const known = await reqOtp(KNOWN);
    sms.sent.length = 0;
    const unknown = await reqOtp(UNKNOWN);
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(Object.keys(unknown.headers).sort()).toEqual(
      expect.arrayContaining(
        Object.keys(known.headers).filter((h) => !['etag', 'date'].includes(h)),
      ),
    );
    expect(sms.sent).toHaveLength(0);
  });

  it('sends an SMS for an unknown number on SIGNUP', async () => {
    const res = await reqOtp(UNKNOWN, 'SIGNUP');
    expect(res.status).toBe(200);
    expect(sms.sent).toHaveLength(1);
  });

  it('applies the same cooldown error to known and unknown numbers', async () => {
    await reqOtp(KNOWN);
    await reqOtp(UNKNOWN);
    const a = await reqOtp(KNOWN);
    const b = await reqOtp(UNKNOWN);
    for (const res of [a, b]) {
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('OTP_COOLDOWN');
      expect(res.headers['retry-after']).toBeDefined();
    }
  });

  it.each([
    ['missing purpose', { mobile: KNOWN, locale: 'mr' }],
    ['non-canonical number', { mobile: '9876543210', locale: 'mr', purpose: 'LOGIN' }],
    ['unsupported locale', { mobile: KNOWN, locale: 'fr', purpose: 'LOGIN' }],
    ['unknown purpose', { mobile: KNOWN, locale: 'mr', purpose: 'STEP_UP' }],
  ])('rejects %s with 422 VALIDATION_FAILED', async (_name, body) => {
    const res = await post('request', body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('limits one IP to 20 requests per hour', async () => {
    for (let i = 0; i < 20; i++) {
      const res = await reqOtp(`+91987650${String(i).padStart(4, '0')}`);
      expect(res.status).toBe(200);
    }
    const res = await reqOtp(`+919876509999`);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
  });
});

describe('POST /auth/otp/verify', () => {
  it('tells a verified known number to LOGIN and a verified new number to SIGNUP', async () => {
    await reqOtp(KNOWN);
    let res = await post('verify', { mobile: KNOWN, purpose: 'LOGIN', code: sms.sent[0]?.code });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { outcome: 'LOGIN' } });

    await reqOtp(UNKNOWN, 'SIGNUP');
    res = await post('verify', { mobile: UNKNOWN, purpose: 'SIGNUP', code: sms.sent[1]?.code });
    expect(res.body).toEqual({ data: { outcome: 'SIGNUP' } });
  });

  it('answers a wrong code the same way for known and unknown numbers', async () => {
    await reqOtp(KNOWN);
    await reqOtp(UNKNOWN);
    const bad = (mobile: string) => post('verify', { mobile, purpose: 'LOGIN', code: '000000' });
    const a = await bad(KNOWN);
    const b = await bad(UNKNOWN);
    for (const res of [a, b]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('OTP_INVALID');
      expect(res.body.error.details).toEqual({ attemptsLeft: 4 });
    }
  });

  it('dies after 5 wrong codes, identically for known and unknown numbers', async () => {
    await reqOtp(KNOWN);
    await reqOtp(UNKNOWN);
    for (const mobile of [KNOWN, UNKNOWN]) {
      let last;
      for (let i = 0; i < 5; i++) {
        last = await post('verify', { mobile, purpose: 'LOGIN', code: '000000' });
      }
      expect(last?.status).toBe(429);
      expect(last?.body.error.code).toBe('OTP_TOO_MANY_ATTEMPTS');
    }
  });

  it('rejects a malformed code with 422 before touching the challenge', async () => {
    await reqOtp(KNOWN);
    const res = await post('verify', { mobile: KNOWN, purpose: 'LOGIN', code: '12ab56' });
    expect(res.status).toBe(422);
    const { rows } = await owner.query('SELECT attempts FROM otp_challenge');
    expect(rows[0].attempts).toBe(0);
  });

  it('reports an expired code', async () => {
    await reqOtp(KNOWN);
    await owner.query(`UPDATE otp_challenge SET expires_at = now() - interval '1 minute'`);
    const res = await post('verify', { mobile: KNOWN, purpose: 'LOGIN', code: sms.sent[0]?.code });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OTP_EXPIRED');
  });
});

describe('response time equalisation', () => {
  it('pads fast and slow paths to the same minimum', async () => {
    const slow = await createTestApp({ OTP_MIN_RESPONSE_MS: '300' });
    try {
      const timed = async (mobile: string) => {
        const t = performance.now();
        await request(slow.getHttpServer())
          .post('/api/v1/auth/otp/request')
          .send({ mobile, locale: 'en', purpose: 'LOGIN' });
        return performance.now() - t;
      };
      const unknownMs = await timed('+919876500002'); // undelivered path
      const knownMs = await timed(KNOWN); // delivered path
      expect(unknownMs).toBeGreaterThanOrEqual(290);
      expect(knownMs).toBeGreaterThanOrEqual(290);
    } finally {
      await slow.close();
    }
  });
});
