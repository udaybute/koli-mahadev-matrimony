import type { ZodType } from 'zod';
import { otpRequestResponseSchema, otpRequestSchema } from './auth.js';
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
    // M1 spike only: proves the Zod -> OpenAPI -> client chain. The real OTP flow is built in M2.
    method: 'post',
    path: '/auth/otp/request',
    operationId: 'requestOtp',
    summary: 'Request a login or registration OTP (spike)',
    tag: 'auth',
    body: otpRequestSchema,
    responses: { 200: otpRequestResponseSchema },
    errors: ['VALIDATION_FAILED', 'RATE_LIMITED'],
  },
];
