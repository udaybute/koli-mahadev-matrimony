import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/app-error.js';
import { CryptoService } from '../../system/index.js';
import { SessionRepository, type NewSessionRow } from '../data/session.repository.js';
import { describeDevice, ipPrefix, type ClientContext } from '../domain/client-context.js';

export interface AuthenticatedMember {
  sessionId: string;
  userId: string;
  status: 'ACTIVE' | 'PAUSED' | 'SUSPENDED' | 'DELETION_PENDING' | 'DELETED';
  locale: 'en' | 'mr' | 'hi';
}

/** A session that exists only in memory until it is stored (alone or inside another transaction). */
export interface PreparedSession {
  /** The secret for the cookie. Never stored, never logged. */
  token: string;
  row: NewSessionRow;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly repo: SessionRepository,
    private readonly crypto: CryptoService,
  ) {}

  /** A fresh random token for every login and signup: no session can be fixated or reused. */
  prepare(ctx: ClientContext): PreparedSession {
    const token = randomBytes(32).toString('base64url');
    const prefix = ipPrefix(ctx.ip);
    return {
      token,
      row: {
        tokenHash: this.hashToken(token),
        deviceLabel: describeDevice(ctx.userAgent),
        ...(prefix ? { ipPrefix: prefix } : {}),
      },
    };
  }

  /** Stores a new session for a member and returns the cookie token. */
  async issue(userId: string, ctx: ClientContext): Promise<string> {
    const prepared = this.prepare(ctx);
    await this.repo.insert(userId, prepared.row);
    return prepared.token;
  }

  /** UNAUTHENTICATED without a token, SESSION_EXPIRED for anything that is not live. */
  async authenticate(token: string | undefined): Promise<AuthenticatedMember> {
    if (!token) throw new AppError('UNAUTHENTICATED');
    const live = await this.repo.findLive(this.hashToken(token));
    if (!live) throw new AppError('SESSION_EXPIRED');
    await this.repo.touch(live.id);
    return { sessionId: live.id, userId: live.user_id, status: live.status, locale: live.locale };
  }

  revoke(sessionId: string, reason: string): Promise<void> {
    return this.repo.revoke(sessionId, reason);
  }

  purgeEnded(): Promise<number> {
    return this.repo.purgeEnded();
  }

  private hashToken(token: string): string {
    return this.crypto.blindIndex(token, 'session');
  }
}
