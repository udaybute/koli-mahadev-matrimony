import { z } from 'zod';
import { indianMobileSchema, localeSchema } from './common.js';

export const otpPurposeSchema = z.enum(['SIGNUP', 'LOGIN']);
export type OtpPurposeInput = z.infer<typeof otpPurposeSchema>;

export const otpRequestSchema = z.object({
  mobile: indianMobileSchema,
  locale: localeSchema,
  purpose: otpPurposeSchema,
  /** Bot-challenge token. Required for SIGNUP and, after a few requests, for LOGIN. */
  captchaToken: z.string().min(1).max(4096).optional(),
});
export type OtpRequest = z.infer<typeof otpRequestSchema>;

/** Identical for known and unknown numbers (anti-enumeration). */
export const otpRequestResponseSchema = z.object({
  resendAfterSeconds: z.number().int().positive(),
});
export type OtpRequestResponse = z.infer<typeof otpRequestResponseSchema>;

export const otpVerifySchema = z.object({
  mobile: indianMobileSchema,
  purpose: otpPurposeSchema,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type OtpVerify = z.infer<typeof otpVerifySchema>;

/**
 * Shown only to someone who has just proved they hold the number.
 * LOGIN: an account exists (the session is issued in M2 step 5).
 * SIGNUP: no account yet (the signup session is issued in M2 step 4).
 */
export const otpVerifyResponseSchema = z.object({
  outcome: z.enum(['LOGIN', 'SIGNUP']),
});
export type OtpVerifyResponse = z.infer<typeof otpVerifyResponseSchema>;
