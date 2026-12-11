import type { CookieOptions } from 'express';

export const SIGNUP_COOKIE = 'kmm_signup';

export function signupCookieOptions(nodeEnv: string): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: nodeEnv === 'production',
    path: '/',
  };
}
