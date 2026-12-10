export interface CaptchaVerifier {
  /** True when the challenge token is valid for this client. Never throws for a bad token. */
  verify(token: string | undefined, ip: string | undefined): Promise<boolean>;
}

export const CAPTCHA_VERIFIER = Symbol('CAPTCHA_VERIFIER');
