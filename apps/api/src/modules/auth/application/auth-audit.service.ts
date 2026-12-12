import { Injectable, Logger } from '@nestjs/common';
import { AuditService, type TxClient } from '../../system/index.js';
import { ipPrefix, type ClientContext } from '../domain/client-context.js';
import type { AuthenticatedMember } from '../domain/authenticated-member.js';

/** The audit actions of the auth module. Upper snake case, like the rest of the audit log. */
export const AUTH_AUDIT = {
  SIGNUP_COMPLETED: 'SIGNUP_COMPLETED',
  LOGIN_SUCCEEDED: 'LOGIN_SUCCEEDED',
  LOGIN_FAILED: 'LOGIN_FAILED',
  SIGNUP_OTP_FAILED: 'SIGNUP_OTP_FAILED',
  LOGOUT: 'LOGOUT',
  SESSION_REVOKED: 'SESSION_REVOKED',
  OTHER_SESSIONS_REVOKED: 'OTHER_SESSIONS_REVOKED',
} as const;

/**
 * What goes into the audit log is decided here, in one place: ids, coarse network prefix, the
 * request id and a reason code. Never an OTP, mobile number, session token, CSRF token or full
 * IP address. (The audit service also redacts any key that looks sensitive.)
 *
 * Signup is written inside the signup transaction, so an account never exists without its audit
 * row. Everything else is best effort: the member's action has already happened, and a failing
 * audit table must not stop someone logging out. A failure is logged loudly (action and error
 * code only) so it is noticed.
 */
@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);

  constructor(private readonly audit: AuditService) {}

  /** Atomic with the account: pass the signup transaction. */
  signupCompleted(
    tx: TxClient,
    a: { userId: string; createdFor: string; locale: string },
    ctx: ClientContext,
  ): Promise<void> {
    return this.audit.record(
      {
        actorType: 'MEMBER',
        actorId: a.userId,
        action: AUTH_AUDIT.SIGNUP_COMPLETED,
        entityType: 'User',
        entityId: a.userId,
        outcome: 'OK',
        after: { createdFor: a.createdFor, locale: a.locale },
        ...this.where(ctx),
      },
      tx,
    );
  }

  loginSucceeded(userId: string, sessionId: string, ctx: ClientContext): Promise<void> {
    return this.safely(AUTH_AUDIT.LOGIN_SUCCEEDED, {
      actorType: 'MEMBER',
      actorId: userId,
      action: AUTH_AUDIT.LOGIN_SUCCEEDED,
      entityType: 'Session',
      entityId: sessionId,
      outcome: 'OK',
      ...this.where(ctx),
    });
  }

  /**
   * A wrong, expired or exhausted OTP. The caller is anonymous. `userId` is set only when the
   * number has an account (for investigating attacks on one member); the number itself is never
   * stored.
   */
  otpFailed(
    purpose: 'LOGIN' | 'SIGNUP',
    reason: string,
    userId: string | null,
    ctx: ClientContext,
  ): Promise<void> {
    const action = purpose === 'LOGIN' ? AUTH_AUDIT.LOGIN_FAILED : AUTH_AUDIT.SIGNUP_OTP_FAILED;
    return this.safely(action, {
      actorType: 'ANONYMOUS',
      action,
      entityType: userId ? 'User' : null,
      entityId: userId,
      outcome: 'FAILED',
      reason,
      ...this.where(ctx),
    });
  }

  logout(member: AuthenticatedMember, ctx: ClientContext): Promise<void> {
    return this.safely(AUTH_AUDIT.LOGOUT, {
      actorType: 'MEMBER',
      actorId: member.userId,
      action: AUTH_AUDIT.LOGOUT,
      entityType: 'Session',
      entityId: member.sessionId,
      outcome: 'OK',
      ...this.where(ctx),
    });
  }

  sessionRevoked(
    member: AuthenticatedMember,
    targetSessionId: string,
    ctx: ClientContext,
  ): Promise<void> {
    return this.safely(AUTH_AUDIT.SESSION_REVOKED, {
      actorType: 'MEMBER',
      actorId: member.userId,
      action: AUTH_AUDIT.SESSION_REVOKED,
      entityType: 'Session',
      entityId: targetSessionId,
      outcome: 'OK',
      after: { ownSession: targetSessionId === member.sessionId },
      ...this.where(ctx),
    });
  }

  otherSessionsRevoked(
    member: AuthenticatedMember,
    count: number,
    ctx: ClientContext,
  ): Promise<void> {
    return this.safely(AUTH_AUDIT.OTHER_SESSIONS_REVOKED, {
      actorType: 'MEMBER',
      actorId: member.userId,
      action: AUTH_AUDIT.OTHER_SESSIONS_REVOKED,
      entityType: 'Session',
      entityId: member.sessionId, // the session that was kept
      outcome: 'OK',
      after: { revokedCount: count },
      ...this.where(ctx),
    });
  }

  private where(ctx: ClientContext): { ipPrefix: string | null; requestId: string | null } {
    return { ipPrefix: ipPrefix(ctx.ip) ?? null, requestId: ctx.requestId ?? null };
  }

  private async safely(
    action: string,
    entry: Parameters<AuditService['record']>[0],
  ): Promise<void> {
    try {
      await this.audit.record(entry);
    } catch (e) {
      // Only the action and the error class/code: error messages can contain row values.
      const code = (e as { code?: unknown }).code;
      this.logger.error(
        `audit write failed: action=${action} error=${e instanceof Error ? e.name : 'unknown'}` +
          (typeof code === 'string' ? ` code=${code}` : ''),
      );
    }
  }
}
