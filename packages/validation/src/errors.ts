import { z } from 'zod';

/** Generic error codes from docs/api-contracts.md §6, with their HTTP status. */
export const ERROR_STATUS = {
  BAD_REQUEST: 400,
  CURSOR_INVALID: 400,
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  SESSION_EXPIRED: 401,
  FORBIDDEN: 403,
  CSRF_FAILED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VERSION_CONFLICT: 412,
  IDEMPOTENCY_KEY_REQUIRED: 428,
  IDEMPOTENCY_KEY_REUSED: 422,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  OTP_INVALID: 400,
  OTP_EXPIRED: 400,
  OTP_TOO_MANY_ATTEMPTS: 429,
  OTP_COOLDOWN: 429,
  OTP_SEND_LIMIT: 429,
  SMS_UNAVAILABLE: 503,
  CAPTCHA_FAILED: 400,
  ELIGIBILITY_NOT_MET: 422,
  ELIGIBILITY_REQUIRED: 409,
  CONSENT_REQUIRED: 422,
  INTERNAL: 500,
  SERVICE_UNAVAILABLE: 503,
  MAINTENANCE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;
export const ERROR_CODES = Object.keys(ERROR_STATUS) as ErrorCode[];

/** Per-field codes, never prose, so Marathi and Hindi UIs can localise (api-contracts §1). */
export const fieldErrorSchema = z.object({
  path: z.string(),
  code: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type FieldError = z.infer<typeof fieldErrorSchema>;

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES as [ErrorCode, ...ErrorCode[]]),
    message: z.string(),
    requestId: z.string(),
    details: z
      .object({ fields: z.array(fieldErrorSchema).optional() })
      .catchall(z.unknown())
      .optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
