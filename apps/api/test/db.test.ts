import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { createPgPool } from '../src/infra/database/database.module.js';
import { APP_URL, OWNER_URL } from './setup/db.js';

let app: pg.Client;
let owner: pg.Client;
let prisma: PrismaClient;

beforeAll(async () => {
  app = new pg.Client({ connectionString: APP_URL });
  owner = new pg.Client({ connectionString: OWNER_URL });
  await Promise.all([app.connect(), owner.connect()]);
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: APP_URL }) });
});
afterAll(async () => {
  await Promise.all([app.end(), owner.end(), prisma.$disconnect()]);
});

describe('audit_log is append-only', () => {
  it('the application role can INSERT', async () => {
    await app.query(
      `INSERT INTO audit_log (actor_type, action, outcome) VALUES ('SYSTEM', 'TEST', 'OK')`,
    );
  });
  it('the application role cannot SELECT, UPDATE, DELETE or TRUNCATE', async () => {
    await expect(app.query('SELECT * FROM audit_log')).rejects.toThrow(/permission denied/);
    await expect(app.query(`UPDATE audit_log SET action = 'X'`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(app.query('DELETE FROM audit_log')).rejects.toThrow(/permission denied/);
    await expect(app.query('TRUNCATE audit_log')).rejects.toThrow(/permission denied/);
  });
  it('even the owner is stopped by the trigger (UPDATE, DELETE, TRUNCATE)', async () => {
    await expect(owner.query(`UPDATE audit_log SET action = 'X'`)).rejects.toThrow(/append-only/);
    await expect(owner.query('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
    await expect(owner.query('TRUNCATE audit_log')).rejects.toThrow(/append-only/);
    const { rows } = await owner.query('SELECT count(*)::int AS n FROM audit_log');
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });
});

describe('privilege matrix for the application role', () => {
  it('has exactly the intended privileges on every table', async () => {
    const { rows } = await owner.query<{ table_name: string; privs: string[] }>(`
      SELECT t.table_name,
             COALESCE(array_agg(g.privilege_type::text ORDER BY g.privilege_type::text)
                      FILTER (WHERE g.privilege_type IS NOT NULL), '{}'::text[]) AS privs
      FROM information_schema.tables t
      LEFT JOIN information_schema.table_privileges g
        ON g.table_name = t.table_name AND g.table_schema = t.table_schema AND g.grantee = 'kmm_app'
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND t.table_name <> '_prisma_migrations'
      GROUP BY t.table_name ORDER BY t.table_name`);
    const byTable = Object.fromEntries(rows.map((r) => [r.table_name, r.privs]));
    // Tables with a deliberately narrower grant than full CRUD.
    const narrow: Record<string, string[]> = {
      audit_log: ['INSERT'],
      consent_version: ['SELECT'], // published by owner migrations/seeds only
      consent_record: ['INSERT', 'SELECT', 'UPDATE'], // evidence: never deleted
      profile: ['INSERT', 'SELECT', 'UPDATE'],
    };
    for (const [table, privs] of Object.entries(byTable)) {
      expect(privs, table).toEqual(narrow[table] ?? ['DELETE', 'INSERT', 'SELECT', 'UPDATE']);
    }
    expect(Object.keys(byTable).sort()).toEqual([
      'app_user',
      'audit_log',
      'consent_record',
      'consent_version',
      'feature_flag',
      'idempotency_key',
      'lookup_value',
      'otp_challenge',
      'outbox_event',
      'profile',
      'signup_session',
      'system_setting',
      'user_session',
    ]);
  });
});

describe('constraints and defaults', () => {
  it('generates UUIDv7 primary keys', async () => {
    const row = await prisma.featureFlag.create({ data: { key: `uuid7-${Date.now()}` } });
    expect(row.id[14]).toBe('7');
  });
  it('enforces unique keys', async () => {
    const key = `dup-${Date.now()}`;
    await prisma.featureFlag.create({ data: { key } });
    await expect(prisma.featureFlag.create({ data: { key } })).rejects.toThrow();
    await prisma.lookupValue.create({ data: { category: 'c', code: 'x', labels: {} } });
    await expect(
      prisma.lookupValue.create({ data: { category: 'c', code: 'x', labels: {} } }),
    ).rejects.toThrow();
    const exp = new Date(Date.now() + 1000);
    await prisma.idempotencyKey.create({
      data: { scope: 's', key: 'k', requestHash: 'h', expiresAt: exp },
    });
    await expect(
      prisma.idempotencyKey.create({
        data: { scope: 's', key: 'k', requestHash: 'h', expiresAt: exp },
      }),
    ).rejects.toThrow();
  });
  it('has the partial index for unpublished outbox events', async () => {
    const { rows } = await owner.query(
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'outbox_event_pending_idx'`,
    );
    expect(rows[0].indexdef).toMatch(/WHERE \(?published_at IS NULL\)?/);
  });
});

describe('session time zone', () => {
  it('app pool sessions are UTC and timestamptz round-trips even if the role says otherwise', async () => {
    // Hostile configuration: the very setting that once broke Prisma's UTC assumption.
    await owner.query(`ALTER ROLE kmm_app SET timezone = 'Asia/Kolkata'`);
    const pool = createPgPool(APP_URL);
    try {
      expect((await pool.query('SHOW timezone')).rows[0].TimeZone).toBe('UTC');

      const client = new PrismaClient({ adapter: new PrismaPg(pool) });
      await owner.query(
        `INSERT INTO idempotency_key (id, scope, key, request_hash, expires_at)
         VALUES (gen_random_uuid(), 'tz-test', 'k1', 'h', now() + interval '1 hour')`,
      );
      const row = await client.idempotencyKey.findUniqueOrThrow({
        where: { scope_key: { scope: 'tz-test', key: 'k1' } },
      });
      const msAhead = row.expiresAt.getTime() - Date.now();
      // Exactly one hour ahead (a 5.5 h shift would fail this by a wide margin).
      expect(Math.abs(msAhead - 3_600_000)).toBeLessThan(60_000);
      await client.$disconnect();
    } finally {
      await owner.query(`DELETE FROM idempotency_key WHERE scope = 'tz-test'`);
      await owner.query('ALTER ROLE kmm_app RESET timezone');
      await pool.end().catch(() => undefined);
    }
  });
});
