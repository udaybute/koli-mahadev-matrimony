import { randomBytes, randomUUID } from 'node:crypto';
import type { SessionSummary } from '@kmm/validation';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/app-error.js';
import { CryptoService } from '../../system/index.js';
import { SessionRepository, type NewSessionRow } from '../data/session.repository.js';
import { AuthAuditService } from './auth-audit.service.js';
import type { AuthenticatedMember } from '../domain/authenticated-member.js';
import { describeDevice, ipPrefix, type ClientContext } from '../domain/client-context.js';

export type { AuthenticatedMember };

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
    private readonly audit: AuthAuditService,
  ) {}

  /** A fresh random token for every login and signup: no session can be fixated or reused. */
  prepare(ctx: ClientContext): PreparedSession {
    const token = randomBytes(32).toString('base64url');
    const prefix = ipPrefix(ctx.ip);
    return {
      token,
      row: {
        id: randomUUID(),
        tokenHash: this.hashToken(token),
        deviceLabel: describeDevice(ctx.userAgent),
        ...(prefix ? { ipPrefix: prefix } : {}),
      },
    };
  }

  /** Stores a new session for a member (a login) and returns the cookie token. */
  async issue(userId: string, ctx: ClientContext): Promise<string> {
    const prepared = this.prepare(ctx);
    await this.repo.insert(userId, prepared.row);
    await this.audit.loginSucceeded(userId, prepared.row.id, ctx);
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

  /**
   * Derived, not stored: a keyed hash of the session id. It changes with every login, cannot be
   * guessed without the server key, and is useless on any other session.
   */
  csrfTokenFor(sessionId: string): string {
    return this.crypto.blindIndex(sessionId, 'csrf');
  }

  async list(member: AuthenticatedMember): Promise<SessionSummary[]> {
    const rows = await this.repo.listLive(member.userId);
    return rows.map((r) => ({
      id: r.id,
      deviceLabel: r.device_label,
      ipPrefix: r.ip_prefix,
      approxLocation: r.approx_location,
      createdAt: r.created_at.toISOString(),
      lastSeenAt: r.last_seen_at.toISOString(),
      current: r.id === member.sessionId,
    }));
  }

  /** NOT_FOUND for an unknown, already ended or someone else's session (no way to tell apart). */
  async revokeOwn(
    member: AuthenticatedMember,
    id: string,
    ctx: ClientContext,
  ): Promise<{ loggedOut: boolean }> {
    if (!(await this.repo.revokeOwned(member.userId, id, 'USER_REVOKED'))) {
      throw new AppError('NOT_FOUND');
    }
    await this.audit.sessionRevoked(member, id, ctx);
    return { loggedOut: id === member.sessionId };
  }

  async revokeOthers(member: AuthenticatedMember, ctx: ClientContext): Promise<number> {
    const count = await this.repo.revokeOthers(
      member.userId,
      member.sessionId,
      'USER_REVOKED_OTHERS',
    );
    if (count > 0) await this.audit.otherSessionsRevoked(member, count, ctx);
    return count;
  }

  async logout(member: AuthenticatedMember, ctx: ClientContext): Promise<void> {
    await this.repo.revoke(member.sessionId, 'LOGOUT');
    await this.audit.logout(member, ctx);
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
