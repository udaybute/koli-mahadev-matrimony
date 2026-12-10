import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.js';
import { maskMobile, normalizeIndianMobile } from '../src/modules/auth/domain/mobile.js';
import type { CaptchaVerifier } from '../src/modules/auth/application/captcha/captcha-verifier.js';
import { NoopCaptchaVerifier } from '../src/modules/auth/application/captcha/noop-captcha.verifier.js';
import { ConsoleSmsProvider } from '../src/modules/auth/application/sms/console-sms.provider.js';
import { renderOtpText } from '../src/modules/auth/application/sms/sms-provider.js';
import { TEST_ENV } from './helpers.js';

describe('normalizeIndianMobile', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['+91-98765-43210', '+919876543210'],
    [' (98765) 43210 ', '+919876543210'],
    ['९८७६५४३२१०', '+919876543210'], // Devanagari digits
    ['६३०००१२३४५', '+916300012345'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
  });

  it.each([
    '',
    '12345',
    '5876543210', // must start 6-9
    '98765432100', // 11 digits, no leading 0
    '+14155552671', // not +91
    '+9198765432', // too short
    '98765abc10',
    '9876543210; DROP TABLE',
    '9'.repeat(30),
  ])('rejects %j', (input) => {
    expect(normalizeIndianMobile(input)).toBeNull();
  });

  it('masks all but the last four digits', () => {
    expect(maskMobile('+919876543210')).toBe('+91 ••••••3210');
  });
});

describe('ConsoleSmsProvider', () => {
  it('records messages in memory and returns a provider id (test mode prints nothing)', async () => {
    const sms = new ConsoleSmsProvider('test');
    const res = await sms.sendOtp({ to: '+919876543210', code: '123456', locale: 'mr' });
    expect(res.providerMessageId).toMatch(/^console-/);
    expect(sms.sent).toHaveLength(1);
    expect(sms.sent[0]?.code).toBe('123456');
  });
  it('keeps only the most recent messages', async () => {
    const sms = new ConsoleSmsProvider('test');
    for (let i = 0; i < 60; i++) {
      await sms.sendOtp({ to: '+919876543210', code: String(i).padStart(6, '0'), locale: 'en' });
    }
    expect(sms.sent).toHaveLength(50);
  });
  it('refuses to run in production', () => {
    expect(() => new ConsoleSmsProvider('production')).toThrow(/production/);
  });
});

describe('NoopCaptchaVerifier', () => {
  it('accepts in development and test, refuses production', async () => {
    const verifier: CaptchaVerifier = new NoopCaptchaVerifier('test');
    expect(await verifier.verify(undefined, undefined)).toBe(true);
    expect(() => new NoopCaptchaVerifier('production')).toThrow(/production/);
  });
});

describe('OTP text', () => {
  it.each(['en', 'mr', 'hi'] as const)('contains the code and expiry in %s', (locale) => {
    const text = renderOtpText(locale, '482913');
    expect(text).toContain('482913');
    expect(text).toContain('5');
  });
});

describe('provider config', () => {
  it('defaults to development-only providers', () => {
    const c = loadConfig({ ...TEST_ENV });
    expect(c.SMS_PROVIDER).toBe('console');
    expect(c.CAPTCHA_PROVIDER).toBe('none');
  });
  it('refuses development-only providers in production, naming both variables', () => {
    let error: unknown;
    try {
      loadConfig({ ...TEST_ENV, NODE_ENV: 'production' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const message = (error as ConfigError).message;
    expect(message).toContain('SMS_PROVIDER');
    expect(message).toContain('CAPTCHA_PROVIDER');
  });
});
