import { settle } from '@kmm/api-client';
import type { OtpPurposeInput } from '@kmm/validation';
import { getCaptchaToken } from './captcha';
import { classifyOtpRequest, type OtpRequestOutcome } from './mobile-entry';
import { sessionApi } from './session-api';

/**
 * Asks the API to send a code. Used by the mobile-entry screen and by "resend" on the code
 * screen, so both follow the same rules and show the same messages. Never throws.
 */
export async function requestOtpCode(input: {
  mobile: string;
  locale: 'en' | 'mr' | 'hi';
  purpose: OtpPurposeInput;
}): Promise<OtpRequestOutcome> {
  let captchaToken: string;
  try {
    captchaToken = await getCaptchaToken();
  } catch {
    return { kind: 'error', message: { source: 'api', code: 'CAPTCHA_FAILED' } };
  }
  const result = await settle(
    sessionApi.api.POST('/api/v1/auth/otp/request', { body: { ...input, captchaToken } }),
  );
  return classifyOtpRequest(result);
}
