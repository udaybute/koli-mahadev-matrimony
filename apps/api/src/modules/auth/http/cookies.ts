import type { CookieOptions } from 'express';
import { SESSION_POLICY } from '../domain/session-policy.js';

export const SIGNUP_COOKIE = 'kmm_signup';

export function signupCookieOptions(nodeEnv: string): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: nodeEnv === 'production',
    path: '/',
  };
}

/**
 * Production uses the host-locked `__Host-` prefix (needs Secure, Path=/, no Domain). Local
 * development runs on plain http, where that prefix cannot be set, so it uses a plain name.
 */
export function sessionCookieName(nodeEnv: string): string {
  return nodeEnv === 'production' ? '__Host-km_session' : 'km_session';
}

export function sessionCookieOptions(nodeEnv: string): CookieOptions {
  return {
    ...signupCookieOptions(nodeEnv),
    maxAge: SESSION_POLICY.absoluteDays * 24 * 3600 * 1000,
  };
}

/** Clearing must repeat the attributes the cookie was set with (minus the lifetime). */
export function sessionClearOptions(nodeEnv: string): CookieOptions {
  return signupCookieOptions(nodeEnv);
}
