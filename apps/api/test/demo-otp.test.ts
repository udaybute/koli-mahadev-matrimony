import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ConsoleSmsProvider } from '../src/modules/auth/application/sms/console-sms.provider.js';
import { SMS_PROVIDER } from '../src/modules/auth/application/sms/sms-provider.js';
import { OtpService } from '../src/modules/auth/application/otp.service.js';
import { applyTestEnv } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

const DEMO = '+919999900001';
const REAL = '+919876543210';
const sms = new ConsoleSmsProvider('test');

let moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
let otp: OtpService;
let owner: pg.Client;

beforeAll(async () => {
  applyTestEnv();
  process.env.DEMO_OTP_CODE = '424242';
  moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_PROVIDER)
    .useValue(sms)
    .compile();
  await moduleRef.init();
  otp = moduleRef.get(OtpService, { strict: false });
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
});
afterAll(async () => {
  delete process.env.DEMO_OTP_CODE;
  await owner.end();
  await moduleRef.close();
});
beforeEach(async () => {
  await owner.query('DELETE FROM otp_challenge');
  sms.sent.length = 0;
});

describe('demo OTP code', () => {
  it('gives a demo number the fixed code, and that code verifies', async () => {
    await otp.issue({ purpose: 'SIGNUP', mobile: DEMO, locale: 'en', deliver: true });
    expect(sms.sent.at(-1)?.code).toBe('424242');
    await expect(
      otp.verify({ purpose: 'SIGNUP', mobile: DEMO, code: '424242' }),
    ).resolves.toBeTruthy();
  });

  it('still rejects a wrong code for a demo number', async () => {
    await otp.issue({ purpose: 'SIGNUP', mobile: DEMO, locale: 'en', deliver: true });
    await expect(
      otp.verify({ purpose: 'SIGNUP', mobile: DEMO, code: '000000' }),
    ).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
  });

  it('keeps random codes for every other number', async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 3; i++) {
      await owner.query('DELETE FROM otp_challenge');
      await otp.issue({ purpose: 'SIGNUP', mobile: REAL, locale: 'en', deliver: true });
      codes.add(sms.sent.at(-1)?.code ?? '');
    }
    expect(codes.has('424242')).toBe(false);
    expect(codes.size).toBeGreaterThan(1);
  });
});
