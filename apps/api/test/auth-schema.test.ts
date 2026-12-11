import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { createPgPool } from '../src/infra/database/database.module.js';
import { APP_URL, OWNER_URL } from './setup/db.js';

let owner: pg.Client;
let app: pg.Client;
let pool: pg.Pool;
let prisma: PrismaClient;

beforeAll(async () => {
  owner = new pg.Client({ connectionString: OWNER_URL });
  app = new pg.Client({ connectionString: APP_URL });
  await Promise.all([owner.connect(), app.connect()]);
  pool = createPgPool(APP_URL);
  prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
});
afterAll(async () => {
  await owner.query(`DELETE FROM consent_record; DELETE FROM profile; DELETE FROM user_session;
    DELETE FROM app_user WHERE mobile_hash LIKE 'authschema-%'; DELETE FROM consent_version WHERE content_hash LIKE 'authschema-%'`);
  await Promise.all([owner.end(), app.end(), prisma.$disconnect()]);
});

describe('auth tables (M2 step 1)', () => {
  it('round-trips a user, session, consent record and draft profile through Prisma', async () => {
    const version = (
      await owner.query(
        `INSERT INTO consent_version (id, type, locale, version, content_hash, effective_at)
         VALUES (gen_random_uuid(), 'TERMS', 'mr', 99, 'authschema-terms', now()) RETURNING id`,
      )
    ).rows[0].id as string;

    const user = await prisma.appUser.create({
      data: { mobileEnc: 'enc', mobileHash: 'authschema-1' },
    });
    expect(user).toMatchObject({ status: 'ACTIVE', locale: 'mr', mobileVerifiedAt: null });

    const session = await prisma.userSession.create({
      data: {
        userId: user.id,
        tokenHash: 'authschema-tok',
        familyId: user.id,
        lastSeenAt: new Date(),
        expiresAt: new Date(Date.now() + 90 * 86_400_000),
      },
    });
    expect(session.revokedAt).toBeNull();

    await prisma.consentRecord.create({
      data: { userId: user.id, consentVersionId: version, source: 'signup' },
    });
    const profile = await prisma.profile.create({ data: { userId: user.id, createdFor: 'SELF' } });
    expect(profile.publicationStatus).toBe('DRAFT');
  });

  it('enforces uniqueness, the locale CHECK and the OTP counter CHECK', async () => {
    await expect(
      prisma.appUser.create({ data: { mobileEnc: 'x', mobileHash: 'authschema-1' } }),
    ).rejects.toThrow();
    await expect(
      app.query(
        `INSERT INTO app_user (id, mobile_enc, mobile_hash, locale, updated_at)
         VALUES (gen_random_uuid(), 'x', 'authschema-2', 'fr', now())`,
      ),
    ).rejects.toThrow(/app_user_locale_check/);
    await expect(
      app.query(
        `INSERT INTO otp_challenge (id, purpose, mobile_hash, code_hash, salt, attempts, last_sent_at, expires_at)
         VALUES (gen_random_uuid(), 'LOGIN', 'h', 'c', 's', -1, now(), now())`,
      ),
    ).rejects.toThrow(/otp_challenge_counters_check/);
  });

  it('keeps consent as evidence: the application cannot delete it or publish consent texts', async () => {
    await expect(app.query('DELETE FROM consent_record')).rejects.toThrow(/permission denied/);
    await expect(
      app.query(
        `INSERT INTO consent_version (id, type, locale, version, content_hash, effective_at)
         VALUES (gen_random_uuid(), 'PRIVACY', 'en', 1, 'authschema-x', now())`,
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(app.query('DELETE FROM profile')).rejects.toThrow(/permission denied/);
  });
});
