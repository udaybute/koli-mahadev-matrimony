import { Inject, Injectable } from '@nestjs/common';
import type { OtpRequest, OtpRequestResponse, OtpVerify, OtpVerifyResponse } from '@kmm/validation';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { CryptoService } from '../../system/index.js';
import { UserRepository } from '../data/user.repository.js';
import { OTP_POLICY, OtpService } from './otp.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly otp: OtpService,
    private readonly users: UserRepository,
    private readonly crypto: CryptoService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'OTP_MIN_RESPONSE_MS'>,
  ) {}

  /**
   * Anti-enumeration (security-privacy.md §4): the response, the status codes and the response
   * time are the same whether or not the number has an account. A LOGIN request for a number
   * with no account stores an undelivered challenge instead of sending an SMS.
   */
  requestOtp(body: OtpRequest, ip: string | undefined): Promise<OtpRequestResponse> {
    return this.atLeast(this.config.OTP_MIN_RESPONSE_MS, async () => {
      const known = await this.hasAccount(body.mobile);
      await this.otp.issue({
        purpose: body.purpose,
        mobile: body.mobile,
        locale: body.locale,
        deliver: body.purpose === 'SIGNUP' || known,
        ...(ip ? { ipHash: this.crypto.blindIndex(ip, 'ip') } : {}),
      });
      return { resendAfterSeconds: OTP_POLICY.cooldownSeconds };
    });
  }

  async verifyOtp(body: OtpVerify): Promise<OtpVerifyResponse> {
    await this.otp.verify({ purpose: body.purpose, mobile: body.mobile, code: body.code });
    // Only reached by someone who just proved they hold the number.
    return { outcome: (await this.hasAccount(body.mobile)) ? 'LOGIN' : 'SIGNUP' };
  }

  private async hasAccount(mobile: string): Promise<boolean> {
    const user = await this.users.findByMobileHash(this.otp.mobileHash(mobile));
    return user !== null && user.status !== 'DELETED';
  }

  /** Makes fast and slow paths (and failures) take at least `ms`. */
  private async atLeast<T>(ms: number, fn: () => Promise<T>): Promise<T> {
    const started = performance.now();
    try {
      return await fn();
    } finally {
      const wait = ms - (performance.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
