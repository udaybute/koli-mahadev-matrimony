import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/app-error.js';
import { CryptoService } from '../../system/index.js';
import {
  SignupSessionRepository,
  type LiveSignupSession,
} from '../data/signup-session.repository.js';
import { MOBILE_INDEX_CONTEXT } from '../domain/mobile-index.js';

const SIGNUP_SESSION_TTL_SECONDS = 30 * 60;

@Injectable()
export class SignupService {
  constructor(
    private readonly repo: SignupSessionRepository,
    private readonly crypto: CryptoService,
  ) {}

  /** Called after a new number proves it holds the SIM. Returns the cookie token. */
  async start(mobile: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.repo.replace({
      tokenHash: this.hashToken(token),
      mobileHash: this.crypto.blindIndex(mobile, MOBILE_INDEX_CONTEXT),
      mobileEnc: this.crypto.encrypt(mobile, MOBILE_INDEX_CONTEXT),
      ttlSeconds: SIGNUP_SESSION_TTL_SECONDS,
    });
    return token;
  }

  /** The live session for a cookie token, or throws UNAUTHENTICATED / SESSION_EXPIRED. */
  async require(token: string | undefined): Promise<LiveSignupSession> {
    if (!token) throw new AppError('UNAUTHENTICATED');
    const session = await this.repo.findLive(this.hashToken(token));
    if (!session) throw new AppError('SESSION_EXPIRED');
    return session;
  }

  /**
   * Both answers must be Yes. Anything else ends the flow and removes the session, so nothing
   * about the person remains (security-privacy.md §4, FR-AUTH-05).
   */
  async answerEligibility(
    token: string | undefined,
    answers: { isAdult: boolean; isKoliMahadevMember: boolean },
  ): Promise<void> {
    const session = await this.require(token);
    if (!answers.isAdult || !answers.isKoliMahadevMember) {
      await this.repo.delete(session.id);
      throw new AppError('ELIGIBILITY_NOT_MET');
    }
    await this.repo.setEligible(session.id);
  }

  /** Idempotency scope for this signup, so a retry works even after the session is used up. */
  scopeFor(token: string): string {
    return `signup-complete:${this.hashToken(token)}`;
  }

  purgeExpired(): Promise<number> {
    return this.repo.purgeExpired();
  }

  private hashToken(token: string): string {
    return this.crypto.blindIndex(token, 'signup-session');
  }
}
