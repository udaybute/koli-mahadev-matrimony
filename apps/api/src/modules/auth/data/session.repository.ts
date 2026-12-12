import { Injectable } from '@nestjs/common';
import type { TxClient } from '../../system/index.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { SESSION_POLICY } from '../domain/session-policy.js';

export interface NewSessionRow {
  tokenHash: string;
  deviceLabel: string;
  ipPrefix?: string;
}

export interface SessionListRow {
  id: string;
  device_label: string;
  ip_prefix: string | null;
  approx_location: string | null;
  created_at: Date;
  last_seen_at: Date;
}

export interface LiveSession {
  id: string;
  user_id: string;
  status: 'ACTIVE' | 'PAUSED' | 'SUSPENDED' | 'DELETION_PENDING' | 'DELETED';
  locale: 'en' | 'mr' | 'hi';
}

/** Works on the normal client and inside a transaction, so signup can create it atomically. */
export async function insertSessionRow(
  db: Pick<TxClient, '$executeRaw'>,
  userId: string,
  s: NewSessionRow,
): Promise<void> {
  await db.$executeRaw`
    WITH s AS (SELECT gen_random_uuid() AS id)
    INSERT INTO user_session
      (id, user_id, token_hash, family_id, device_label, ip_prefix, last_seen_at, expires_at)
    SELECT s.id, ${userId}::uuid, ${s.tokenHash}, s.id, ${s.deviceLabel}, ${s.ipPrefix ?? null},
           now(), now() + make_interval(days => ${SESSION_POLICY.absoluteDays}::int)
    FROM s`;
}

/** Every time comparison uses the database clock. */
@Injectable()
export class SessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  insert(userId: string, s: NewSessionRow): Promise<void> {
    return insertSessionRow(this.prisma, userId, s);
  }

  /** Live = not revoked, inside the absolute limit and inside the idle limit. */
  async findLive(tokenHash: string): Promise<LiveSession | null> {
    const rows = await this.prisma.$queryRaw<LiveSession[]>`
      SELECT s.id, s.user_id, u.status, u.locale
      FROM user_session s JOIN app_user u ON u.id = s.user_id
      WHERE s.token_hash = ${tokenHash}
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND s.last_seen_at > now() - make_interval(days => ${SESSION_POLICY.idleDays}::int)
        AND u.status <> 'DELETED'`;
    return rows[0] ?? null;
  }

  /** The member's own live sessions, most recently used first. */
  listLive(userId: string): Promise<SessionListRow[]> {
    return this.prisma.$queryRaw<SessionListRow[]>`
      SELECT id, device_label, ip_prefix, approx_location, created_at, last_seen_at
      FROM user_session
      WHERE user_id = ${userId}::uuid
        AND revoked_at IS NULL
        AND expires_at > now()
        AND last_seen_at > now() - make_interval(days => ${SESSION_POLICY.idleDays}::int)
      ORDER BY last_seen_at DESC, created_at DESC`;
  }

  /**
   * Revokes one live session (same criteria as findLive), but only if it belongs to `userId`. False when there is no such
   * live session of theirs, so another member's id looks exactly like an unknown one.
   */
  async revokeOwned(userId: string, id: string, reason: string): Promise<boolean> {
    const changed = await this.prisma.$executeRaw`
      UPDATE user_session SET revoked_at = now(), revoke_reason = ${reason}
      WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
        AND revoked_at IS NULL
        AND expires_at > now()
        AND last_seen_at > now() - make_interval(days => ${SESSION_POLICY.idleDays}::int)`;
    return changed > 0;
  }

  /** Revokes the member's other live sessions. Returns how many were ended. */
  revokeOthers(userId: string, keepId: string, reason: string): Promise<number> {
    return this.prisma.$executeRaw`
      UPDATE user_session SET revoked_at = now(), revoke_reason = ${reason}
      WHERE user_id = ${userId}::uuid AND id <> ${keepId}::uuid
        AND revoked_at IS NULL AND expires_at > now()
        AND last_seen_at > now() - make_interval(days => ${SESSION_POLICY.idleDays}::int)`;
  }

  /** Slides the idle window, at most once per touchAfterMinutes. */
  async touch(id: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE user_session SET last_seen_at = now()
      WHERE id = ${id}::uuid
        AND last_seen_at < now() - make_interval(mins => ${SESSION_POLICY.touchAfterMinutes}::int)`;
  }

  async revoke(id: string, reason: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE user_session SET revoked_at = now(), revoke_reason = ${reason}
      WHERE id = ${id}::uuid AND revoked_at IS NULL`;
  }

  /**
   * Retention (security-privacy.md §12): an ended session is kept for retentionDays, then deleted,
   * however it ended. A session ends when it is revoked, reaches its absolute limit, or has been
   * idle for idleDays (so idle sessions go after idleDays + retentionDays without a visit).
   * Live sessions match none of these. The database clock decides.
   */
  purgeEnded(): Promise<number> {
    const { idleDays, retentionDays } = SESSION_POLICY;
    return this.prisma.$executeRaw`
      DELETE FROM user_session
      WHERE (revoked_at IS NOT NULL
             AND revoked_at < now() - make_interval(days => ${retentionDays}::int))
         OR expires_at < now() - make_interval(days => ${retentionDays}::int)
         OR last_seen_at < now() - make_interval(days => ${idleDays + retentionDays}::int)`;
  }
}
