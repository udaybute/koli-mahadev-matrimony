import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import type { TxClient } from '../../system/index.js';
import { insertSessionRow, type NewSessionRow } from './session.repository.js';

export interface NewAccount {
  signupSessionId: string;
  mobileHash: string;
  mobileEnc: string;
  locale: 'en' | 'mr' | 'hi';
  createdFor: 'SELF' | 'SON' | 'DAUGHTER' | 'BROTHER' | 'SISTER' | 'OTHER_FAMILY';
  consentVersionIds: string[];
  ipHash?: string;
  /** The member's first login session, stored in the same transaction as the account. */
  session: NewSessionRow;
  /** Runs inside the same transaction right after the user row is created (the audit row). */
  inTransaction?: (tx: TxClient, userId: string) => Promise<void>;
}

export type CreateOutcome = 'CREATED' | 'SESSION_GONE' | 'NUMBER_TAKEN';

@Injectable()
export class AccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * User, draft profile, consent records and first session are created together or not at all.
   * Deleting the signup session first makes it single-use: of two simultaneous submissions,
   * only one can proceed.
   */
  create(a: NewAccount): Promise<CreateOutcome> {
    return this.prisma.$transaction(async (tx): Promise<CreateOutcome> => {
      const used =
        await tx.$executeRaw`DELETE FROM signup_session WHERE id = ${a.signupSessionId}::uuid`;
      if (used === 0) return 'SESSION_GONE';

      const users = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO app_user (id, mobile_enc, mobile_hash, mobile_verified_at, locale, updated_at)
        VALUES (gen_random_uuid(), ${a.mobileEnc}, ${a.mobileHash}, now(), ${a.locale}, now())
        ON CONFLICT (mobile_hash) DO NOTHING
        RETURNING id`;
      const userId = users[0]?.id;
      if (!userId) return 'NUMBER_TAKEN'; // the transaction still commits the session delete
      // Right after the account exists, so any later failure must roll this back as well.
      await a.inTransaction?.(tx, userId);

      await tx.$executeRaw`
        INSERT INTO profile (id, user_id, created_for, updated_at)
        VALUES (gen_random_uuid(), ${userId}::uuid, ${a.createdFor}::profile_created_for, now())`;
      await tx.$executeRaw`
        INSERT INTO consent_record (id, user_id, consent_version_id, source, ip_hash)
        SELECT gen_random_uuid(), ${userId}::uuid, v, 'signup', ${a.ipHash ?? null}
        FROM unnest(${a.consentVersionIds}::uuid[]) AS v`;
      await insertSessionRow(tx, userId, a.session);
      return 'CREATED';
    });
  }
}
