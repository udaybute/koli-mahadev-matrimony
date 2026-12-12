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

export const signupEligibilitySchema = z.object({
  isAdult: z.boolean(),
  isKoliMahadevMember: z.boolean(),
});
export type SignupEligibility = z.infer<typeof signupEligibilitySchema>;

export const signupEligibilityResponseSchema = z.object({ next: z.literal('COMPLETE') });
export type SignupEligibilityResponse = z.infer<typeof signupEligibilityResponseSchema>;

export const consentTypeSchema = z.enum([
  'TERMS',
  'PRIVACY',
  'COMMUNITY_DECLARATION',
  'AGE_DECLARATION',
]);
export type ConsentTypeValue = z.infer<typeof consentTypeSchema>;

/** The current version of every consent text, for every locale. The client picks its own. */
export const currentConsentsResponseSchema = z.object({
  consents: z.array(
    z.object({
      id: z.string().uuid(),
      type: consentTypeSchema,
      locale: localeSchema,
      version: z.number().int().positive(),
      contentHash: z.string(),
      effectiveAt: z.string(),
    }),
  ),
});
export type CurrentConsentsResponse = z.infer<typeof currentConsentsResponseSchema>;

export const createdForSchema = z.enum([
  'SELF',
  'SON',
  'DAUGHTER',
  'BROTHER',
  'SISTER',
  'OTHER_FAMILY',
]);
export type CreatedFor = z.infer<typeof createdForSchema>;

/** Terms and Privacy must be sent explicitly. There is no default-true (FR-AUTH, privacy-first). */
export const signupCompleteSchema = z.object({
  createdFor: createdForSchema,
  locale: localeSchema,
  consents: z.array(z.object({ consentVersionId: z.string().uuid() })).max(8),
});
export type SignupComplete = z.infer<typeof signupCompleteSchema>;

export const signupCompleteResponseSchema = z.object({ created: z.literal(true) });
export type SignupCompleteResponse = z.infer<typeof signupCompleteResponseSchema>;

export const accountStatusSchema = z.enum([
  'ACTIVE',
  'PAUSED',
  'SUSPENDED',
  'DELETION_PENDING',
  'DELETED',
]);
export type AccountStatus = z.infer<typeof accountStatusSchema>;

/** Who the current session belongs to. Later steps add the CSRF token and the profile stage. */
export const meSessionResponseSchema = z.object({
  account: z.object({
    id: z.string().uuid(),
    status: accountStatusSchema,
    locale: localeSchema,
  }),
});
export type MeSessionResponse = z.infer<typeof meSessionResponseSchema>;
