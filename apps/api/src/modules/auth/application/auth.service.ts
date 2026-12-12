import { Inject, Injectable } from '@nestjs/common';
import type { OtpRequest, OtpRequestResponse, OtpVerify, OtpVerifyResponse } from '@kmm/validation';
import { AppError } from '../../../common/app-error.js';
import { RateLimitService, type RateLimitRule } from '../../../common/rate-limit.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { CryptoService } from '../../system/index.js';
import { UserRepository } from '../data/user.repository.js';
import { CAPTCHA_VERIFIER, type CaptchaVerifier } from './captcha/captcha-verifier.js';
import type { ClientContext } from '../domain/client-context.js';
import { AuthAuditService } from './auth-audit.service.js';
import { OTP_POLICY, OtpService } from './otp.service.js';
import { SessionService } from './session.service.js';
import { SignupService } from './signup.service.js';

/** After this many OTP requests from one IP in an hour, LOGIN needs a CAPTCHA too (SIGNUP always does). */
const CAPTCHA_AFTER: RateLimitRule = { name: 'otp-captcha', limit: 3, windowSeconds: 3600 };
/** Per browser (device cookie). Clearing cookies resets it, so the per-IP limit still matters. */
const DEVICE_LIMIT: RateLimitRule = { name: 'otp-device', limit: 10, windowSeconds: 3600 };

export interface RequestContext {
  ip: string | undefined;
  deviceId: string | undefined;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly otp: OtpService,
    private readonly users: UserRepository,
    private readonly crypto: CryptoService,
    private readonly signup: SignupService,
    private readonly sessions: SessionService,
    private readonly audit: AuthAuditService,
    private readonly rateLimit: RateLimitService,
    @Inject(CAPTCHA_VERIFIER) private readonly captcha: CaptchaVerifier,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'OTP_MIN_RESPONSE_MS'>,
  ) {}

  /**
   * Anti-enumeration (security-privacy.md §4): the response, the status codes and the response
   * time are the same whether or not the number has an account. A LOGIN request for a number
   * with no account stores an undelivered challenge instead of sending an SMS.
   */
  requestOtp(body: OtpRequest, ctx: RequestContext): Promise<OtpRequestResponse> {
    const { ip, deviceId } = ctx;
    return this.atLeast(this.config.OTP_MIN_RESPONSE_MS, async () => {
      // Abuse checks depend only on the client and the purpose, never on whether the number
      // has an account, so they cannot be used to tell numbers apart.
      const deviceHash = deviceId ? this.crypto.blindIndex(deviceId, 'device') : undefined;
      if (deviceHash) {
        const hit = await this.rateLimit.hit(DEVICE_LIMIT, deviceHash);
        if (!hit.allowed) {
          throw new AppError('RATE_LIMITED', undefined, undefined, {
            'Retry-After': String(hit.resetSeconds),
          });
        }
      }
      const seen = await this.rateLimit.hit(CAPTCHA_AFTER, ip ?? 'unknown');
      if (body.purpose === 'SIGNUP' || !seen.allowed) {
        if (!(await this.captcha.verify(body.captchaToken, ip))) {
          throw new AppError('CAPTCHA_FAILED', undefined, { captchaRequired: true });
        }
      }

      const known = await this.hasAccount(body.mobile);
      await this.otp.issue({
        purpose: body.purpose,
        mobile: body.mobile,
        locale: body.locale,
        deliver: body.purpose === 'SIGNUP' || known,
        ...(ip ? { ipHash: this.crypto.blindIndex(ip, 'ip') } : {}),
        ...(deviceHash ? { deviceId: deviceHash } : {}),
      });
      return { resendAfterSeconds: OTP_POLICY.cooldownSeconds };
    });
  }

  /**
   * Exactly one of `sessionToken` (a known member: logged in) and `signupToken` (a new number:
   * signup started) is set. The controller turns it into a cookie and never puts it in the body.
   */
  async verifyOtp(
    body: OtpVerify,
    client: ClientContext,
  ): Promise<{ response: OtpVerifyResponse; signupToken?: string; sessionToken?: string }> {
    try {
      await this.otp.verify({ purpose: body.purpose, mobile: body.mobile, code: body.code });
    } catch (e) {
      if (e instanceof AppError && e.code.startsWith('OTP_')) {
        // Same work for a known and an unknown number (lookup + one audit row), so a failed
        // attempt does not take measurably longer for one of them.
        const user = await this.findAccount(body.mobile);
        await this.audit.otpFailed(body.purpose, e.code, user?.id ?? null, client);
      }
      throw e;
    }
    // Only reached by someone who just proved they hold the number.
    const user = await this.findAccount(body.mobile);
    if (user) {
      return {
        response: { outcome: 'LOGIN' },
        sessionToken: await this.sessions.issue(user.id, client),
      };
    }
    return { response: { outcome: 'SIGNUP' }, signupToken: await this.signup.start(body.mobile) };
  }

  private async findAccount(mobile: string): Promise<{ id: string } | null> {
    const user = await this.users.findByMobileHash(this.otp.mobileHash(mobile));
    return user && user.status !== 'DELETED' ? { id: user.id } : null;
  }

  private async hasAccount(mobile: string): Promise<boolean> {
    return (await this.findAccount(mobile)) !== null;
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
