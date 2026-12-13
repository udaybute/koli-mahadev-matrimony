/**
 * The bot challenge for OTP requests. Only the "none" provider exists so far (development and
 * tests: the API accepts any token). A production provider (e.g. Cloudflare Turnstile) must be
 * added here and in the API's CAPTCHA_VERIFIER before launch; until then the API refuses to
 * start in production with CAPTCHA_PROVIDER=none, so this cannot go live by accident.
 */
const PROVIDER = process.env.NEXT_PUBLIC_CAPTCHA_PROVIDER ?? 'none';

export async function getCaptchaToken(): Promise<string> {
  if (PROVIDER === 'none') return 'dev-none';
  throw new Error(`Captcha provider "${PROVIDER}" is not implemented`);
}
