import { z } from 'zod';
import { indianMobileSchema, localeSchema } from './common.js';

/**
 * M1 spike endpoint contract (Zod -> OpenAPI -> typed client).
 * The real OTP flow is built in M2; this only proves the chain.
 */
export const otpRequestSchema = z.object({
  mobile: indianMobileSchema,
  locale: localeSchema,
});
export type OtpRequest = z.infer<typeof otpRequestSchema>;

/** Identical for known and unknown numbers (anti-enumeration). */
export const otpRequestResponseSchema = z.object({
  resendAfterSeconds: z.number().int().positive(),
});
export type OtpRequestResponse = z.infer<typeof otpRequestResponseSchema>;
