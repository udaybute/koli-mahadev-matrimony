import { z } from 'zod';

const url = (protocols: string[]) =>
  z.string().refine((v) => {
    try {
      return protocols.includes(new URL(v).protocol);
    } catch {
      return false;
    }
  }, 'must be a valid URL');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Runtime connection (least-privilege application role). */
  DATABASE_URL: url(['postgresql:', 'postgres:']),
  /** Owner connection, used by migrations only. */
  DATABASE_URL_MIGRATE: url(['postgresql:', 'postgres:']).optional(),
  REDIS_URL: url(['redis:', 'rediss:']),
  WEB_ORIGIN: url(['http:', 'https:']).default('http://localhost:3000'),
  /** Base64 of 32 random bytes. Keys are versioned: ENCRYPTION_KEYS="v1:<b64>,v2:<b64>". */
  ENCRYPTION_KEYS: z.string().min(1),
  ENCRYPTION_ACTIVE_KEY_ID: z.string().min(1),
  /** Separate secret for the HMAC blind index. Base64 of 32 random bytes. */
  BLIND_INDEX_KEY: z.string().min(1),
  /** OTP delivery. 'console' prints to the terminal (development and test only). */
  SMS_PROVIDER: z.enum(['console']).default('console'),
  /** Minimum time an OTP request takes, so known and unknown numbers cannot be told apart by timing. */
  OTP_MIN_RESPONSE_MS: z.coerce.number().int().min(0).max(5000).default(800),
  /**
   * Development demo login: when set (six digits), the reserved demo numbers +91 99999 00000 to
   * +91 99999 00009 always receive this code. Real numbers are unaffected. Refused in production.
   */
  DEMO_OTP_CODE: z
    .string()
    .regex(/^\d{6}$/, 'must be exactly six digits')
    .optional(),
  /** Bot challenge. 'none' accepts everything (development and test only). */
  CAPTCHA_PROVIDER: z.enum(['none']).default('none'),
  SWAGGER_ENABLED: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type AppConfig = z.infer<typeof envSchema>;
export const APP_CONFIG = Symbol('APP_CONFIG');

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Validates the environment and fails fast with the names of the bad variables.
 * Values are never included in the message (they may be secrets).
 */
export function loadConfig(raw: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  const config = parsed.data;
  if (config.NODE_ENV === 'production' && config.SWAGGER_ENABLED) {
    throw new ConfigError(['SWAGGER_ENABLED: must not be enabled in production']);
  }
  if (config.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (config.DEMO_OTP_CODE !== undefined) {
      problems.push('DEMO_OTP_CODE: must not be set in production');
    }
    if (config.SMS_PROVIDER === 'console') {
      problems.push('SMS_PROVIDER: "console" is not allowed in production');
    }
    if (config.CAPTCHA_PROVIDER === 'none') {
      problems.push('CAPTCHA_PROVIDER: "none" is not allowed in production');
    }
    if (problems.length > 0) throw new ConfigError(problems);
  }
  return config;
}
