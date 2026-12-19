import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/app-error.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { CryptoService } from '../../system/index.js';
import { OtpRepository, type OtpPurposeValue } from '../data/otp.repository.js';
import { isDemoMobile } from '../domain/demo-otp.js';
import { MOBILE_INDEX_CONTEXT } from '../domain/mobile-index.js';
import { SMS_PROVIDER, type OtpLocale, type SmsProvider } from './sms/sms-provider.js';

/** security-privacy.md §4 */
export const OTP_POLICY = {
  ttlSeconds: 5 * 60,
  maxAttempts: 5,
  cooldownSeconds: 30,
  hourlyLimit: 5,
  dailyLimit: 10,
} as const;

/** Stored instead of a real hash when no SMS is sent (see IssueOtpInput.deliver). It never matches. */
const UNDELIVERED = 'undeliverable';

export interface IssueOtpInput {
  purpose: OtpPurposeValue;
  /** Normalised E.164 number (normalizeIndianMobile). */
  mobile: string;
  locale: OtpLocale;
  /**
   * False for a LOGIN request from a number with no account: the challenge is stored and counted
   * exactly like a real one, but no SMS is sent and no code can ever match. That keeps verify
   * behaviour (invalid, expired, too many attempts) identical for known and unknown numbers.
   */
  deliver: boolean;
  ipHash?: string;
  deviceId?: string;
}

export interface IssuedOtp {
  challengeId: string;
  expiresAt: Date;
  resendAvailableAt: Date;
}

@Injectable()
export class OtpService {
  constructor(
    private readonly repo: OtpRepository,
    private readonly crypto: CryptoService,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'DEMO_OTP_CODE'>,
  ) {}

  mobileHash(mobile: string): string {
    return this.crypto.blindIndex(mobile, MOBILE_INDEX_CONTEXT);
  }

  async issue(input: IssueOtpInput): Promise<IssuedOtp> {
    const demo = this.config.DEMO_OTP_CODE;
    const code =
      demo !== undefined && isDemoMobile(input.mobile)
        ? demo
        : randomInt(0, 1_000_000).toString().padStart(6, '0');
    const salt = randomBytes(16).toString('hex');
    const outcome = await this.repo.issue({
      purpose: input.purpose,
      mobileHash: this.mobileHash(input.mobile),
      codeHash: input.deliver ? this.hashCode(code, salt) : UNDELIVERED,
      salt,
      ...OTP_POLICY,
      ...(input.ipHash ? { ipHash: input.ipHash } : {}),
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
    });

    if (outcome.kind === 'COOLDOWN') {
      throw new AppError(
        'OTP_COOLDOWN',
        undefined,
        { retryAfterSeconds: outcome.retryAfterSeconds },
        { 'Retry-After': String(outcome.retryAfterSeconds) },
      );
    }
    if (outcome.kind === 'LIMIT') throw new AppError('OTP_SEND_LIMIT');

    if (input.deliver) {
      try {
        const { providerMessageId } = await this.sms.sendOtp({
          to: input.mobile,
          code,
          locale: input.locale,
        });
        await this.repo.setProviderMessageId(outcome.id, providerMessageId);
      } catch {
        // Deliberately no logging of the error: provider messages can echo the number or code.
        await this.repo.abandon(outcome.id);
        throw new AppError('SMS_UNAVAILABLE');
      }
    }
    return {
      challengeId: outcome.id,
      expiresAt: outcome.expiresAt,
      resendAvailableAt: outcome.resendAvailableAt,
    };
  }

  /** Resolves on success (the challenge is consumed); throws an OTP_* AppError otherwise. */
  async verify(input: {
    purpose: OtpPurposeValue;
    mobile: string;
    code: string;
  }): Promise<{ challengeId: string }> {
    const mobileHash = this.mobileHash(input.mobile);
    const attempt = await this.repo.registerAttempt(mobileHash, input.purpose);
    if (!attempt) {
      const why = await this.repo.classifyDead(mobileHash, input.purpose);
      if (why === 'EXPIRED') throw new AppError('OTP_EXPIRED');
      if (why === 'EXHAUSTED') throw new AppError('OTP_TOO_MANY_ATTEMPTS');
      throw new AppError('OTP_INVALID');
    }

    if (!this.matches(input.code, attempt.salt, attempt.code_hash)) {
      if (attempt.attempts >= attempt.max_attempts) throw new AppError('OTP_TOO_MANY_ATTEMPTS');
      throw new AppError('OTP_INVALID', undefined, {
        attemptsLeft: attempt.max_attempts - attempt.attempts,
      });
    }
    if (!(await this.repo.consume(attempt.id))) throw new AppError('OTP_INVALID');
    return { challengeId: attempt.id };
  }

  purgeEnded(): Promise<number> {
    return this.repo.purgeEnded();
  }

  /** Keyed hash: the server pepper makes a leaked table useless for brute-forcing 6 digits. */
  private hashCode(code: string, salt: string): string {
    return this.crypto.blindIndex(`${salt}:${code}`, 'otp');
  }

  private matches(code: string, salt: string, storedHash: string): boolean {
    const expected = Buffer.from(this.hashCode(code, salt));
    const stored = Buffer.from(storedHash);
    return expected.length === stored.length && timingSafeEqual(expected, stored);
  }
}
