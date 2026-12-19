/**
 * Reserved demo numbers for development testing: +91 99999 00000 to +91 99999 00009.
 * They only get a fixed code when DEMO_OTP_CODE is set, which production refuses to start with.
 */
const DEMO_MOBILE = /^\+9199999000\d{2}$/;

export function isDemoMobile(e164: string): boolean {
  return DEMO_MOBILE.test(e164) && Number(e164.slice(-2)) <= 9;
}
