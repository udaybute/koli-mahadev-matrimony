import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.js';
import { TEST_ENV } from './helpers.js';

describe('config validation', () => {
  it('accepts a complete environment and applies defaults', () => {
    const c = loadConfig({ ...TEST_ENV });
    expect(c.PORT).toBe(4000);
    expect(c.WEB_ORIGIN).toBe('http://localhost:3000');
    expect(c.SWAGGER_ENABLED).toBe(false);
  });

  it('fails fast and names every bad variable, without echoing values', () => {
    const secret = 'super-secret-value-123';
    let error: unknown;
    try {
      loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'not-a-url', REDIS_URL: secret, PORT: '99999' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const message = (error as ConfigError).message;
    for (const name of [
      'DATABASE_URL',
      'REDIS_URL',
      'PORT',
      'ENCRYPTION_KEYS',
      'ENCRYPTION_ACTIVE_KEY_ID',
      'BLIND_INDEX_KEY',
    ]) {
      expect(message).toContain(name);
    }
    expect(message).not.toContain(secret);
    expect(message).not.toContain('not-a-url');
  });

  it('refuses Swagger in production', () => {
    expect(() =>
      loadConfig({ ...TEST_ENV, NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }),
    ).toThrow(/SWAGGER_ENABLED/);
  });

  it('rejects a non-postgres database URL', () => {
    expect(() => loadConfig({ ...TEST_ENV, DATABASE_URL: 'mysql://u:p@h/db' })).toThrow(
      /DATABASE_URL/,
    );
  });
});

describe('demo OTP code', () => {
  it('accepts six digits outside production', () => {
    expect(loadConfig({ ...TEST_ENV, DEMO_OTP_CODE: '123456' }).DEMO_OTP_CODE).toBe('123456');
    expect(() => loadConfig({ ...TEST_ENV, DEMO_OTP_CODE: '12345' })).toThrow(ConfigError);
  });
  it('is refused in production', () => {
    expect(() =>
      loadConfig({ ...TEST_ENV, NODE_ENV: 'production', DEMO_OTP_CODE: '123456' }),
    ).toThrow(/DEMO_OTP_CODE/);
  });
});
