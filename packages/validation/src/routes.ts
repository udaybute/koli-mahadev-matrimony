import type { ZodType } from 'zod';
import {
  currentConsentsResponseSchema,
  logoutResponseSchema,
  meSessionResponseSchema,
  revokeOtherSessionsResponseSchema,
  revokeSessionResponseSchema,
  sessionListResponseSchema,
  otpRequestResponseSchema,
  otpRequestSchema,
  otpVerifyResponseSchema,
  otpVerifySchema,
  signupCompleteResponseSchema,
  signupCompleteSchema,
  signupEligibilityResponseSchema,
  signupEligibilitySchema,
} from './auth.js';
import type { ErrorCode } from './errors.js';
import { readinessSchema } from './health.js';

export interface RouteDefinition {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Path relative to the API base (`/api/v1`), except bare routes. */
  path: string;
  operationId: string;
  summary: string;
  tag: string;
  /** Bare routes (health) are not wrapped as `{ data }` and live outside `/api/v1`. */
  bare?: boolean;
  body?: ZodType;
  /** HTTP status -> Zod schema of the payload. Wrapped in `{ data }` unless the route is bare. */
  responses: Record<number, ZodType>;
  /** Needs the X-CSRF-Token header (every cookie-authenticated unsafe method). */
  csrf?: boolean;
  /** Error codes this route can return, for documentation. */
  errors?: ErrorCode[];
}

/**
 * The contract registry (ADR-005): one definition per endpoint, written in Zod.
 * The OpenAPI document and the typed client are generated from it.
 * Real endpoints are added here as each milestone builds them.
 */
export const routes: RouteDefinition[] = [
  {
    method: 'get',
    path: '/health/ready',
    operationId: 'getReadiness',
    summary: 'Readiness: database and Redis reachable',
    tag: 'system',
    bare: true,
    responses: { 200: readinessSchema, 503: readinessSchema },
  },
  {
    method: 'post',
    path: '/auth/otp/request',
    operationId: 'requestOtp',
    summary:
      'Request a sign-in or registration OTP (identical response for known and unknown numbers)',
    tag: 'auth',
    body: otpRequestSchema,
    responses: { 200: otpRequestResponseSchema },
    errors: [
      'VALIDATION_FAILED',
      'RATE_LIMITED',
      'OTP_COOLDOWN',
      'OTP_SEND_LIMIT',
      'SMS_UNAVAILABLE',
    ],
  },
  {
    method: 'post',
    path: '/auth/otp/verify',
    operationId: 'verifyOtp',
    summary: 'Verify an OTP',
    tag: 'auth',
    body: otpVerifySchema,
    responses: { 200: otpVerifyResponseSchema },
    errors: [
      'VALIDATION_FAILED',
      'RATE_LIMITED',
      'OTP_INVALID',
      'OTP_EXPIRED',
      'OTP_TOO_MANY_ATTEMPTS',
    ],
  },
  {
    method: 'post',
    path: '/auth/signup/eligibility',
    operationId: 'answerEligibility',
    summary: 'Answer the adult and community declarations. A "No" ends signup and stores nothing',
    tag: 'auth',
    body: signupEligibilitySchema,
    responses: { 200: signupEligibilityResponseSchema },
    errors: [
      'VALIDATION_FAILED',
      'RATE_LIMITED',
      'UNAUTHENTICATED',
      'SESSION_EXPIRED',
      'ELIGIBILITY_NOT_MET',
    ],
  },
  {
    method: 'get',
    path: '/legal/consents/current',
    operationId: 'getCurrentConsents',
    summary: 'Current consent versions (all types and locales)',
    tag: 'privacy',
    responses: { 200: currentConsentsResponseSchema },
  },
  {
    method: 'post',
    path: '/auth/signup/complete',
    operationId: 'completeSignup',
    summary: 'Create the account, consents and draft profile (needs an Idempotency-Key header)',
    tag: 'auth',
    body: signupCompleteSchema,
    responses: { 201: signupCompleteResponseSchema },
    errors: [
      'VALIDATION_FAILED',
      'RATE_LIMITED',
      'UNAUTHENTICATED',
      'SESSION_EXPIRED',
      'IDEMPOTENCY_KEY_REQUIRED',
      'IDEMPOTENCY_KEY_REUSED',
      'ELIGIBILITY_REQUIRED',
      'CONSENT_REQUIRED',
      'CONFLICT',
    ],
  },
  {
    method: 'get',
    path: '/me/session',
    operationId: 'getMySession',
    summary: 'The account behind the current login session',
    tag: 'auth',
    responses: { 200: meSessionResponseSchema },
    errors: ['UNAUTHENTICATED', 'SESSION_EXPIRED'],
  },
  {
    method: 'post',
    path: '/auth/logout',
    operationId: 'logout',
    summary: 'Log out: ends the current session on the server and clears its cookie',
    tag: 'auth',
    csrf: true,
    responses: { 200: logoutResponseSchema },
    errors: ['UNAUTHENTICATED', 'SESSION_EXPIRED', 'CSRF_FAILED', 'RATE_LIMITED'],
  },
  {
    method: 'get',
    path: '/me/sessions',
    operationId: 'listMySessions',
    summary: 'Where the member is logged in (live sessions only)',
    tag: 'auth',
    responses: { 200: sessionListResponseSchema },
    errors: ['UNAUTHENTICATED', 'SESSION_EXPIRED'],
  },
  {
    method: 'delete',
    path: '/me/sessions/{id}',
    operationId: 'revokeMySession',
    summary: "Log out one of the member's own sessions (404 for anyone else's)",
    tag: 'auth',
    csrf: true,
    responses: { 200: revokeSessionResponseSchema },
    errors: [
      'UNAUTHENTICATED',
      'SESSION_EXPIRED',
      'CSRF_FAILED',
      'VALIDATION_FAILED',
      'NOT_FOUND',
      'RATE_LIMITED',
    ],
  },
  {
    method: 'post',
    path: '/me/sessions/revoke-others',
    operationId: 'revokeOtherSessions',
    summary: 'Log out every session except the current one',
    tag: 'auth',
    csrf: true,
    responses: { 200: revokeOtherSessionsResponseSchema },
    errors: ['UNAUTHENTICATED', 'SESSION_EXPIRED', 'CSRF_FAILED', 'RATE_LIMITED'],
  },
];
