import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ConsoleSmsProvider } from '../src/modules/auth/application/sms/console-sms.provider.js';
import {
  SMS_PROVIDER,
  type SmsProvider,
} from '../src/modules/auth/application/sms/sms-provider.js';
import { OtpService } from '../src/modules/auth/application/otp.service.js';
import { applyTestEnv } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

const MOBILE = '+919876543210';
const sms = new ConsoleSmsProvider('test');
let failSms = false;
const provider: SmsProvider = {
  sendOtp: (m) => {
    if (failSms) return Promise.reject(new Error('provider down'));
    return sms.sendOtp(m);
  },
};

let moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
let otp: OtpService;
let owner: pg.Client;

beforeAll(async () => {
  applyTestEnv();
  moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_PROVIDER)
    .useValue(provider)
    .compile();
  await moduleRef.init();
  otp = moduleRef.get(OtpService, { strict: false });
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
});
afterAll(async () => {
  await owner.end();
  await moduleRef.close();
});
beforeEach(async () => {
  await owner.query('DELETE FROM otp_challenge');
  sms.sent.length = 0;
  failSms = false;
});

const issue = (deliver = true) =>
  otp.issue({ purpose: 'LOGIN', mobile: MOBILE, locale: 'mr', deliver });
const verify = (code: string) => otp.verify({ purpose: 'LOGIN', mobile: MOBILE, code });
const lastCode = () => sms.sent.at(-1)?.code ?? '';
const wrong = () => (lastCode() === '000000' ? '111111' : '000000');
/** Pretend the previous send happened a while ago (clears the cooldown). */
const age = (seconds: number, column = 'last_sent_at') =>
  owner.query(`UPDATE otp_challenge SET ${column} = ${column} - make_interval(secs => $1)`, [
    seconds,
  ]);

describe('issue', () => {
  it('sends a 6-digit code and stores only a keyed hash', async () => {
    const res = await issue();
    expect(sms.sent).toHaveLength(1);
    expect(lastCode()).toMatch(/^\d{6}$/);
    expect(sms.sent[0]?.to).toBe(MOBILE);
    const { rows } = await owner.query('SELECT * FROM otp_challenge WHERE id = $1', [
      res.challengeId,
    ]);
    const row = rows[0];
    expect(JSON.stringify(row)).not.toContain(lastCode() + '"'); // no plaintext code
    expect(JSON.stringify(row)).not.toContain('9876543210'); // no plaintext number
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.provider_message_id).toMatch(/^console-/);
    expect(res.expiresAt.getTime() - Date.now()).toBeGreaterThan(4 * 60_000);
    expect(res.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000);
  });

  it('enforces the 30 s resend cooldown and reports the wait', async () => {
    await issue();
    const err = await issue().catch((e: unknown) => e);
    expect(err).toMatchObject({
      code: 'OTP_COOLDOWN',
      headers: { 'Retry-After': expect.any(String) },
    });
    expect(
      (err as { details: { retryAfterSeconds: number } }).details.retryAfterSeconds,
    ).toBeGreaterThan(0);
    expect(sms.sent).toHaveLength(1);
  });

  it('a new code invalidates the previous one', async () => {
    await issue();
    const first = lastCode();
    await age(31);
    await issue();
    const second = lastCode();
    expect(second).not.toBe(first);
    await expect(verify(first === second ? wrong() : first)).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
    await expect(verify(second)).resolves.toMatchObject({ challengeId: expect.any(String) });
  });

  it('allows at most 5 sends per hour', async () => {
    for (let i = 0; i < 5; i++) {
      await issue();
      await age(31);
    }
    await expect(issue()).rejects.toMatchObject({ code: 'OTP_SEND_LIMIT' });
    expect(sms.sent).toHaveLength(5);
  });

  it('allows at most 10 sends per day', async () => {
    for (let i = 0; i < 10; i++) {
      await issue();
      await age(2 * 3600, 'created_at'); // keep the hourly count low
      await age(2 * 3600);
    }
    await expect(issue()).rejects.toMatchObject({ code: 'OTP_SEND_LIMIT' });
  });

  it('reports SMS_UNAVAILABLE, kills the challenge and releases the cooldown', async () => {
    failSms = true;
    await expect(issue()).rejects.toMatchObject({ code: 'SMS_UNAVAILABLE' });
    failSms = false;
    await expect(issue()).resolves.toBeTruthy(); // not blocked by the 30 s cooldown
    expect(sms.sent).toHaveLength(1);
  });

  it('lets only one of several simultaneous requests through', async () => {
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => issue()));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'OTP_COOLDOWN' });
    }
    expect(sms.sent).toHaveLength(1);
  });
});

describe('verify', () => {
  it('accepts the right code once, then it is spent', async () => {
    await issue();
    const code = lastCode();
    await expect(verify(code)).resolves.toBeTruthy();
    await expect(verify(code)).rejects.toMatchObject({ code: 'OTP_INVALID' });
  });

  it('counts wrong guesses and kills the challenge after 5', async () => {
    await issue();
    for (let left = 4; left >= 1; left--) {
      await expect(verify(wrong())).rejects.toMatchObject({
        code: 'OTP_INVALID',
        details: { attemptsLeft: left },
      });
    }
    await expect(verify(wrong())).rejects.toMatchObject({ code: 'OTP_TOO_MANY_ATTEMPTS' });
    // Even the correct code no longer works.
    await expect(verify(lastCode())).rejects.toMatchObject({ code: 'OTP_TOO_MANY_ATTEMPTS' });
  });

  it('rejects an expired code', async () => {
    await issue();
    await age(6 * 60, 'expires_at');
    await expect(verify(lastCode())).rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  it('allows only one success when the right code is used in parallel', async () => {
    await issue();
    const code = lastCode();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => verify(code)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('does not let parallel guesses exceed the attempt cap', async () => {
    await issue();
    const bad = wrong();
    await Promise.allSettled(Array.from({ length: 12 }, () => verify(bad)));
    const { rows } = await owner.query('SELECT attempts, max_attempts FROM otp_challenge');
    expect(rows[0].attempts).toBe(rows[0].max_attempts);
  });

  it('treats a number with no challenge like a wrong code', async () => {
    await expect(verify('123456')).rejects.toMatchObject({ code: 'OTP_INVALID' });
  });

  it('keeps purposes apart', async () => {
    await issue();
    await expect(
      otp.verify({ purpose: 'SIGNUP', mobile: MOBILE, code: lastCode() }),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });
  });
});

describe('undelivered challenge (unknown number on LOGIN)', () => {
  it('sends nothing but is counted and rate-limited like a real one', async () => {
    const res = await issue(false);
    expect(sms.sent).toHaveLength(0);
    expect(res.resendAvailableAt.getTime()).toBeGreaterThan(Date.now());
    await expect(issue(false)).rejects.toMatchObject({ code: 'OTP_COOLDOWN' });
  });

  it('fails verification exactly like a wrong code, and dies after 5 attempts', async () => {
    await issue(false);
    for (let i = 0; i < 4; i++) {
      await expect(verify('123456')).rejects.toMatchObject({ code: 'OTP_INVALID' });
    }
    await expect(verify('123456')).rejects.toMatchObject({ code: 'OTP_TOO_MANY_ATTEMPTS' });
  });

  it('expires like a real one', async () => {
    await issue(false);
    await age(6 * 60, 'expires_at');
    await expect(verify('123456')).rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });
});

describe('housekeeping', () => {
  it('purges challenges that ended over a day ago', async () => {
    await issue();
    await age(2 * 86_400, 'expires_at');
    expect(await otp.purgeEnded()).toBe(1);
  });
});
