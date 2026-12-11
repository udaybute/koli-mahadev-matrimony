import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

export interface LiveSignupSession {
  id: string;
  mobile_hash: string;
  mobile_enc: string;
  eligibility_answers: { isAdult: true; isKoliMahadevMember: true } | null;
}

/** Expiry is decided by the database clock. */
@Injectable()
export class SignupSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One live session per number: starting a new one replaces any earlier one. */
  async replace(p: {
    tokenHash: string;
    mobileHash: string;
    mobileEnc: string;
    ttlSeconds: number;
  }): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.$executeRaw`DELETE FROM signup_session WHERE mobile_hash = ${p.mobileHash}`,
      this.prisma.$executeRaw`
        INSERT INTO signup_session (id, token_hash, mobile_hash, mobile_enc, expires_at)
        VALUES (gen_random_uuid(), ${p.tokenHash}, ${p.mobileHash}, ${p.mobileEnc},
                now() + make_interval(secs => ${p.ttlSeconds}::double precision))`,
    ]);
  }

  async findLive(tokenHash: string): Promise<LiveSignupSession | null> {
    const rows = await this.prisma.$queryRaw<LiveSignupSession[]>`
      SELECT id, mobile_hash, mobile_enc, eligibility_answers
      FROM signup_session WHERE token_hash = ${tokenHash} AND expires_at > now()`;
    return rows[0] ?? null;
  }

  async setEligible(id: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE signup_session
      SET eligibility_answers = '{"isAdult":true,"isKoliMahadevMember":true}'::jsonb
      WHERE id = ${id}::uuid`;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.$executeRaw`DELETE FROM signup_session WHERE id = ${id}::uuid`;
  }

  purgeExpired(): Promise<number> {
    return this.prisma.$executeRaw`DELETE FROM signup_session WHERE expires_at <= now()`;
  }
}
