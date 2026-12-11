import type { Params } from 'nestjs-pino';
import { REQUEST_ID_HEADER } from '@kmm/constants';
import type { AppConfig } from '../config/env.js';

/** Fields that must never appear in logs (security-privacy.md). */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.otp',
  '*.code',
  '*.mobile',
  '*.email',
  '*.password',
  '*.token',
  '*.dateOfBirth',
  '*.body',
];

export function loggerParams(config: Pick<AppConfig, 'LOG_LEVEL' | 'NODE_ENV'>): Params {
  return {
    pinoHttp: {
      level: config.LOG_LEVEL,
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      genReqId: (req) => (req as { id?: string }).id ?? 'unknown',
      customProps: () => ({}),
      serializers: {
        // Log only what is needed: no query strings (may carry identifiers), no bodies.
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url.split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/health') },
      messageKey: 'msg',
      customReceivedMessage: undefined,
      // Tests stay quiet unless a test sets LOG_LEVEL explicitly (the log-capture test does).
      ...(config.NODE_ENV === 'test' && config.LOG_LEVEL === 'info' ? { level: 'silent' } : {}),
    },
    exclude: [],
  };
}

export { REQUEST_ID_HEADER };
