import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

export type OtpPurposeValue = 'SIGNUP' | 'LOGIN' | 'STEP_UP';

export interface NewChallenge {
  purpose: OtpPurposeValue;
  mobileHash: string;
  codeHash: string;
  salt: string;
  ttlSeconds: number;
  maxAttempts: number;
  cooldownSeconds: number;
  hourlyLimit: number;
  dailyLimit: number;
  ipHash?: string;
  deviceId?: string;
}

export type IssueOutcome =
  | { kind: 'COOLDOWN'; retryAfterSeconds: number }
  | { kind: 'LIMIT' }
  | { kind: 'OK'; id: string; expiresAt: Date; resendAvailableAt: Date };

export interface AttemptRow {
  id: string;
  code_hash: string;
  salt: string;
  attempts: number;
  max_attempts: number;
}

/** Every time comparison here uses the database clock (now()). */
@Injectable()
export class OtpRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Checks cooldown and send limits, retires the previous challenge and stores the new one in a
   * single transaction. A per-number advisory lock makes concurrent requests take turns.
   */
  issue(c: NewChallenge): Promise<IssueOutcome> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${c.mobileHash}, 0))`;

      const [stats] = await tx.$queryRaw<{ hour: bigint; day: bigint; cooldown: number }[]>`
        SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS hour,
               count(*) AS day,
               COALESCE(GREATEST(0, EXTRACT(EPOCH FROM (
                 max(last_sent_at) + make_interval(secs => ${c.cooldownSeconds}::double precision) - now()
               ))), 0)::float8 AS cooldown
        FROM otp_challenge
        WHERE mobile_hash = ${c.mobileHash} AND created_at > now() - interval '1 day'`;

      if ((stats?.cooldown ?? 0) > 0) {
        return { kind: 'COOLDOWN', retryAfterSeconds: Math.ceil(stats?.cooldown ?? 0) };
      }
      if (Number(stats?.hour ?? 0) >= c.hourlyLimit || Number(stats?.day ?? 0) >= c.dailyLimit) {
        return { kind: 'LIMIT' };
      }

      // A new challenge invalidates the previous one for this number and purpose.
      await tx.$executeRaw`
        UPDATE otp_challenge SET expires_at = now()
        WHERE mobile_hash = ${c.mobileHash} AND purpose = ${c.purpose}::otp_purpose
          AND consumed_at IS NULL AND expires_at > now()`;

      const [row] = await tx.$queryRaw<{ id: string; expires_at: Date; resend_at: Date }[]>`
        INSERT INTO otp_challenge
          (id, purpose, mobile_hash, code_hash, salt, max_attempts, last_sent_at, expires_at, ip_hash, device_id)
        VALUES
          (gen_random_uuid(), ${c.purpose}::otp_purpose, ${c.mobileHash}, ${c.codeHash}, ${c.salt},
           ${c.maxAttempts}, now(), now() + make_interval(secs => ${c.ttlSeconds}::double precision),
           ${c.ipHash ?? null}, ${c.deviceId ?? null})
        RETURNING id, expires_at,
          last_sent_at + make_interval(secs => ${c.cooldownSeconds}::double precision) AS resend_at`;
      if (!row) throw new Error('OTP challenge was not stored');
      return {
        kind: 'OK',
        id: row.id,
        expiresAt: row.expires_at,
        resendAvailableAt: row.resend_at,
      };
    });
  }

  async setProviderMessageId(id: string, providerMessageId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE otp_challenge SET provider_message_id = ${providerMessageId} WHERE id = ${id}::uuid`;
  }

  /** Delivery failed: kill the challenge and release the resend cooldown (the send still counts toward limits). */
  async abandon(id: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE otp_challenge SET expires_at = now(), last_sent_at = now() - interval '1 day'
      WHERE id = ${id}::uuid`;
  }

  /**
   * Counts one verification attempt on the latest live challenge, atomically, so parallel
   * guesses cannot exceed the cap. Returns null if there is nothing to attempt.
   */
  async registerAttempt(mobileHash: string, purpose: OtpPurposeValue): Promise<AttemptRow | null> {
    const rows = await this.prisma.$queryRaw<AttemptRow[]>`
      UPDATE otp_challenge SET attempts = attempts + 1
      WHERE id = (
        SELECT id FROM otp_challenge
        WHERE mobile_hash = ${mobileHash} AND purpose = ${purpose}::otp_purpose AND consumed_at IS NULL
        ORDER BY created_at DESC LIMIT 1)
        AND expires_at > now() AND attempts < max_attempts
      RETURNING id, code_hash, salt, attempts, max_attempts`;
    return rows[0] ?? null;
  }

  /** Why registerAttempt found nothing. Read-only. */
  async classifyDead(
    mobileHash: string,
    purpose: OtpPurposeValue,
  ): Promise<'NONE' | 'EXPIRED' | 'EXHAUSTED'> {
    const [row] = await this.prisma.$queryRaw<{ expired: boolean; exhausted: boolean }[]>`
      SELECT expires_at <= now() AS expired, attempts >= max_attempts AS exhausted
      FROM otp_challenge
      WHERE mobile_hash = ${mobileHash} AND purpose = ${purpose}::otp_purpose AND consumed_at IS NULL
      ORDER BY created_at DESC LIMIT 1`;
    if (!row) return 'NONE';
    if (row.expired) return 'EXPIRED';
    return row.exhausted ? 'EXHAUSTED' : 'NONE';
  }

  /** Single use: true for exactly one caller. */
  async consume(id: string): Promise<boolean> {
    const n = await this.prisma.$executeRaw`
      UPDATE otp_challenge SET consumed_at = now()
      WHERE id = ${id}::uuid AND consumed_at IS NULL AND expires_at > now()`;
    return n === 1;
  }

  /** Housekeeping: removes challenges that ended more than a day ago. */
  async purgeEnded(): Promise<number> {
    return this.prisma
      .$executeRaw`DELETE FROM otp_challenge WHERE expires_at < now() - interval '1 day'`;
  }
}
