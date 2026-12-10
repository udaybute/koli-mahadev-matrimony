import type { CaptchaVerifier } from './captcha-verifier.js';

/** Development and test only: accepts every request. Refuses to run in production. */
export class NoopCaptchaVerifier implements CaptchaVerifier {
  constructor(env: 'development' | 'test' | 'production') {
    if (env === 'production') {
      throw new Error('NoopCaptchaVerifier must not be used in production');
    }
  }
  verify(): Promise<boolean> {
    return Promise.resolve(true);
  }
}
