import fs from 'node:fs';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REDIS } from '../src/infra/redis/redis.module.js';
import { CAPTCHA_VERIFIER } from '../src/modules/auth/application/captcha/captcha-verifier.js';
import { OtpService } from '../src/modules/auth/application/otp.service.js';
import { SMS_PROVIDER, type OtpSms } from '../src/modules/auth/application/sms/sms-provider.js';
import { createTestApp } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

const KNOWN = '+919876543210';
const UNKNOWN = '+919876500001';
const num = (i: number) => `+91987650${String(i).padStart(4, '0')}`;

const sent: OtpSms[] = [];
let failSms = false;
const fakeSms = {
  sendOtp: (m: OtpSms) => {
    if (failSms) return Promise.reject(new Error(`provider rejected ${m.to} with code ${m.code}`));
    sent.push(m);
    return Promise.resolve({ providerMessageId: 'fake-1' });
  },
};
/** Accepts only the token "good". */
const fakeCaptcha = { verify: (token: string | undefined) => Promise.resolve(token === 'good') };

let app: NestExpressApplication;
let redis: Redis;
let otp: OtpService;
let owner: pg.Client;

beforeAll(async () => {
  app = await createTestApp({ LOG_LEVEL: 'debug' }, (b) =>
    b
      .overrideProvider(SMS_PROVIDER)
      .useValue(fakeSms)
      .overrideProvider(CAPTCHA_VERIFIER)
      .useValue(fakeCaptcha),
  );
  redis = app.get(REDIS, { strict: false });
  otp = app.get(OtpService, { strict: false });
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
  sent.length = 0;
  failSms = false;
});

const post = (path: string, body: object, cookie?: string) => {
  const r = request(app.getHttpServer()).post(`/api/v1/auth/otp/${path}`);
  return (cookie ? r.set('Cookie', cookie) : r).send(body);
};
const reqOtp = (mobile: string, extra: object = {}, cookie?: string) =>
  post('request', { mobile, locale: 'en', purpose: 'LOGIN', ...extra }, cookie);

describe('CAPTCHA', () => {
  it('is always required for SIGNUP, and says so', async () => {
    const none = await reqOtp(UNKNOWN, { purpose: 'SIGNUP' });
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('CAPTCHA_FAILED');
    expect(none.body.error.details).toEqual({ captchaRequired: true });

    const bad = await reqOtp(UNKNOWN, { purpose: 'SIGNUP', captchaToken: 'nope' });
    expect(bad.body.error.code).toBe('CAPTCHA_FAILED');
    expect(sent).toHaveLength(0);

    const ok = await reqOtp(UNKNOWN, { purpose: 'SIGNUP', captchaToken: 'good' });
    expect(ok.status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('is required for LOGIN only after 3 requests from one IP in an hour', async () => {
    for (let i = 0; i < 3; i++) expect((await reqOtp(num(i))).status).toBe(200);
    const fourth = await reqOtp(num(3));
    expect(fourth.status).toBe(400);
    expect(fourth.body.error.code).toBe('CAPTCHA_FAILED');
    expect((await reqOtp(num(3), { captchaToken: 'good' })).status).toBe(200);
  });

  it('fails identically for known and unknown numbers', async () => {
    const a = await reqOtp(KNOWN, { purpose: 'SIGNUP' });
    const b = await reqOtp(UNKNOWN, { purpose: 'SIGNUP' });
    expect(a.status).toBe(b.status);
    expect(a.body.error.code).toBe(b.body.error.code);
    expect(a.body.error.details).toEqual(b.body.error.details);
  });
});

describe('device id', () => {
  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) =>
      c.startsWith('kmm_did='),
    );

  it('issues an opaque, HttpOnly, SameSite=Lax cookie and reuses it', async () => {
    const first = await reqOtp(num(1), { captchaToken: 'good' });
    const setCookie = cookieOf(first);
    expect(setCookie).toMatch(/^kmm_did=[A-Za-z0-9_-]{32};/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const value = setCookie?.split(';')[0] ?? '';
    const second = await reqOtp(num(2), { captchaToken: 'good' }, value);
    expect(cookieOf(second)).toBeUndefined(); // already has one
    const { rows } = await owner.query('SELECT device_id FROM otp_challenge');
    expect(new Set(rows.map((r) => r.device_id)).size).toBe(1); // same device on both challenges
    expect(rows[0].device_id).not.toContain(value.split('=')[1]); // stored hashed
  });

  it('replaces a malformed cookie', async () => {
    const res = await reqOtp(num(1), { captchaToken: 'good' }, 'kmm_did=short');
    expect(cookieOf(res)).toMatch(/^kmm_did=[A-Za-z0-9_-]{32};/);
  });

  it('limits one device to 10 requests per hour', async () => {
    const first = await reqOtp(num(0), { captchaToken: 'good' });
    const cookie = cookieOf(first)?.split(';')[0] ?? '';
    for (let i = 1; i < 10; i++) {
      expect((await reqOtp(num(i), { captchaToken: 'good' }, cookie)).status).toBe(200);
    }
    const eleventh = await reqOtp(num(10), { captchaToken: 'good' }, cookie);
    expect(eleventh.status).toBe(429);
    expect(eleventh.body.error.code).toBe('RATE_LIMITED');
    expect(eleventh.headers['retry-after']).toBeDefined();
  });
});

describe('logs never contain OTPs, phone numbers or tokens', () => {
  it('stays clean across success, failure, validation and SMS-error paths', async () => {
    // pino's destination writes to fd 1 with fs.write (async) or fs.writeSync; capture both.
    const lines: string[] = [];
    const realWrite = fs.write;
    const realWriteSync = fs.writeSync;
    const capture = (args: unknown[]) => {
      if (args[0] === 1 || args[0] === 2) lines.push(String(args[1]));
    };
    const spies = [
      vi.spyOn(fs, 'write').mockImplementation(((...args: unknown[]) => {
        capture(args);
        return Reflect.apply(realWrite, fs, args) as unknown;
      }) as typeof fs.write),
      vi.spyOn(fs, 'writeSync').mockImplementation(((...args: unknown[]) => {
        capture(args);
        return Reflect.apply(realWriteSync, fs, args) as unknown;
      }) as typeof fs.writeSync),
    ];

    const secrets: string[] = ['9876543210', '9876500001', 'secret-captcha-token-123'];
    try {
      const first = await reqOtp(KNOWN, { captchaToken: 'good' });
      const cookie = (first.headers['set-cookie'] as unknown as string[])[0] ?? '';
      secrets.push(cookie.split(';')[0]?.split('=')[1] ?? 'missing-cookie');
      const code = sent[0]?.code ?? 'missing-code';
      secrets.push(code);

      await post('verify', { mobile: KNOWN, purpose: 'LOGIN', code: '000000' });
      await post('verify', { mobile: KNOWN, purpose: 'LOGIN', code });
      await reqOtp(KNOWN, { captchaToken: 'good' }); // cooldown error
      await reqOtp(UNKNOWN, { purpose: 'SIGNUP', captchaToken: 'secret-captcha-token-123' }); // captcha rejected
      await post('request', { mobile: '9876500001', locale: 'en', purpose: 'LOGIN' }); // validation error
      failSms = true;
      await reqOtp(num(5), { captchaToken: 'good' }); // SMS provider error echoing number and code
      await post('verify', { mobile: UNKNOWN, purpose: 'LOGIN', code: '123456' });
      secrets.push('123456');
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 200)); // let async log writes flush
      for (const spy of spies) spy.mockRestore();
    }

    const output = lines.join('');
    // Not vacuous: request logging really was on.
    expect(output).toContain('/api/v1/auth/otp/request');
    expect(output).toContain('/api/v1/auth/otp/verify');
    for (const secret of secrets) {
      // 6-digit codes need digit boundaries (they could sit inside a longer number by chance).
      const isCode = /^\d{6}$/.test(secret);
      const found = isCode
        ? new RegExp(`(?<!\\d)${secret}(?!\\d)`).test(output)
        : output.includes(secret);
      expect(found, `log output leaked "${secret.slice(0, 4)}…"`).toBe(false);
    }
  });
});
