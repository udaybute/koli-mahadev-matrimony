import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/common/app-error.js';
import { AppModule } from '../src/app.module.js';
import { AuditService } from '../src/modules/system/application/audit.service.js';
import { BullEventPublisher } from '../src/modules/system/application/bullmq-publisher.js';
import { FeatureFlagService } from '../src/modules/system/application/feature-flag.service.js';
import { IdempotencyService } from '../src/modules/system/application/idempotency.service.js';
import {
  EVENT_PUBLISHER,
  DOMAIN_EVENTS_QUEUE,
  type EventPublisher,
  type PublishedEvent,
} from '../src/modules/system/application/outbox-publisher.js';
import { OutboxRelayService } from '../src/modules/system/application/outbox-relay.service.js';
import { OutboxService } from '../src/modules/system/application/outbox.service.js';
import { SettingsService } from '../src/modules/system/application/settings.service.js';
import { SystemRepository } from '../src/modules/system/data/system.repository.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { applyTestEnv } from './helpers.js';
import { OWNER_URL } from './setup/db.js';

class FakePublisher implements EventPublisher {
  delivered: string[] = [];
  failNext = 0;
  delayMs = 0;
  async publish(e: PublishedEvent): Promise<void> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error('queue down');
    }
    this.delivered.push(e.id);
  }
}

const fake = new FakePublisher();
let moduleRef: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>>;
let owner: pg.Client;

const get = <T>(t: new (...a: never[]) => T): T => moduleRef.get(t, { strict: false });

beforeAll(async () => {
  applyTestEnv();
  moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EVENT_PUBLISHER)
    .useValue(fake)
    .compile();
  await moduleRef.init();
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
});
afterAll(async () => {
  await moduleRef.close();
  await owner.end();
});
beforeEach(async () => {
  await owner.query(
    'TRUNCATE outbox_event, idempotency_key, feature_flag, system_setting, lookup_value',
  );
  fake.delivered = [];
  fake.failNext = 0;
  fake.delayMs = 0;
});

const aggId = '0198a000-0000-7000-8000-000000000001';
const ev = (type = 'TEST_EVENT') => ({
  aggregateType: 'Test',
  aggregateId: aggId,
  type,
  payload: { ref: 'abc' },
});
const pending = async (): Promise<number> =>
  (await owner.query('SELECT count(*)::int n FROM outbox_event WHERE published_at IS NULL')).rows[0]
    .n;

describe('outbox', () => {
  it('commits the event together with the state change', async () => {
    const outbox = get(OutboxService);
    const prisma = get(PrismaService);
    await prisma.$transaction(async (tx) => {
      await tx.featureFlag.create({ data: { key: 'tx-commit' } });
      await outbox.append(tx, ev());
    });
    expect(await pending()).toBe(1);
  });
  it('rolls the event back with the state change', async () => {
    const outbox = get(OutboxService);
    const prisma = get(PrismaService);
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.featureFlag.create({ data: { key: 'tx-rollback' } });
        await outbox.append(tx, ev());
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await pending()).toBe(0);
    expect((await owner.query(`SELECT 1 FROM feature_flag WHERE key='tx-rollback'`)).rowCount).toBe(
      0,
    );
  });
  it('relays pending events once and marks them published', async () => {
    const outbox = get(OutboxService);
    const relay = get(OutboxRelayService);
    const prisma = get(PrismaService);
    await prisma.$transaction(async (tx) => {
      await outbox.append(tx, ev('A'));
      await outbox.append(tx, ev('B'));
    });
    expect(await relay.runOnce()).toBe(2);
    expect(await pending()).toBe(0);
    expect(await relay.runOnce()).toBe(0);
    expect(fake.delivered).toHaveLength(2);
  });
  it('is at-least-once: a crash after publishing but before commit republishes the event', async () => {
    const outbox = get(OutboxService);
    const relay = get(OutboxRelayService);
    const prisma = get(PrismaService);
    const repo = get(SystemRepository);
    const { id } = await prisma.$transaction((tx) => outbox.append(tx, ev()));
    const original = repo.markOutboxPublished.bind(repo);
    repo.markOutboxPublished = () => Promise.reject(new Error('process died before commit'));
    try {
      await expect(relay.runOnce()).rejects.toThrow('process died');
    } finally {
      repo.markOutboxPublished = original;
    }
    expect(fake.delivered).toEqual([id]); // delivered once to the queue...
    expect(await pending()).toBe(1); // ...but still pending in the database
    expect(await relay.runOnce()).toBe(1); // recovery pass delivers it again
    expect(fake.delivered).toEqual([id, id]); // duplicate is expected; consumers dedupe by event id
    expect(await pending()).toBe(0);
  });
  it('backs off failed publishes and retries them later', async () => {
    const outbox = get(OutboxService);
    const relay = get(OutboxRelayService);
    const prisma = get(PrismaService);
    const { id } = await prisma.$transaction((tx) => outbox.append(tx, ev()));
    fake.failNext = 1;
    expect(await relay.runOnce()).toBe(0);
    const row = (
      await owner.query(
        `SELECT attempts, last_error,
                EXTRACT(EPOCH FROM (available_at - now()))::float8 AS remaining
         FROM outbox_event WHERE id=$1`,
        [id],
      )
    ).rows[0];
    expect(row).toMatchObject({ attempts: 1, last_error: 'queue down' });
    // First backoff is 2 s. Allow slack for the time elapsed since it was written, so the
    // check is not a race against the clock.
    expect(row.remaining).toBeGreaterThan(0.5);
    expect(row.remaining).toBeLessThanOrEqual(2);
    expect(await relay.runOnce()).toBe(0); // not due yet
    await owner.query(
      `UPDATE outbox_event SET available_at = now() - interval '1 second' WHERE id=$1`,
      [id],
    );
    expect(await relay.runOnce()).toBe(1);
  });
  it('two relays never deliver the same event concurrently (SKIP LOCKED)', async () => {
    const outbox = get(OutboxService);
    const relay = get(OutboxRelayService);
    const prisma = get(PrismaService);
    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < 10; i++) await outbox.append(tx, ev(`E${i}`));
    });
    fake.delayMs = 40;
    const [a, b] = await Promise.all([relay.runOnce(10), relay.runOnce(10)]);
    expect(a + b).toBe(10);
    expect(new Set(fake.delivered).size).toBe(10);
    expect(fake.delivered).toHaveLength(10);
  });
  it('BullMQ publisher deduplicates a republished event by job id', async () => {
    const publisher = new BullEventPublisher({
      REDIS_URL: process.env.REDIS_URL as string,
    } as never);
    const queue = new Queue(DOMAIN_EVENTS_QUEUE, {
      connection: { host: 'localhost', port: 6379, db: 15 },
    });
    await queue.obliterate({ force: true });
    const event: PublishedEvent = {
      id: '0198a000-0000-7000-8000-0000000000aa',
      aggregateType: 'T',
      aggregateId: aggId,
      type: 'X',
      payload: {},
    };
    await publisher.publish(event);
    await publisher.publish(event);
    expect((await queue.getJobCounts('waiting', 'delayed')).waiting).toBe(1);
    await queue.obliterate({ force: true });
    await queue.close();
    await publisher.onApplicationShutdown();
  });
});

describe('idempotency', () => {
  const key = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';
  it('replays the stored response for the same key and body', async () => {
    const svc = get(IdempotencyService);
    let calls = 0;
    const handler = async () => {
      calls += 1;
      return { status: 201, body: { id: 'x' } };
    };
    const first = await svc.execute('interest.send', key, { to: 'a', note: 'hi' }, handler);
    const second = await svc.execute('interest.send', key, { note: 'hi', to: 'a' }, handler); // key order differs
    expect(calls).toBe(1);
    expect(first).toMatchObject({ status: 201, replayed: false });
    expect(second).toEqual({ status: 201, body: { id: 'x' }, replayed: true });
  });
  it('rejects the same key with a different body', async () => {
    const svc = get(IdempotencyService);
    await svc.execute('s', key, { a: 1 }, async () => ({ status: 200, body: {} }));
    await expect(
      svc.execute('s', key, { a: 2 }, async () => ({ status: 200, body: {} })),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });
  it('scopes keys: the same key in another scope is independent', async () => {
    const svc = get(IdempotencyService);
    let calls = 0;
    const h = async () => {
      calls += 1;
      return { status: 200, body: {} };
    };
    await svc.execute('scope-a', key, {}, h);
    await svc.execute('scope-b', key, {}, h);
    expect(calls).toBe(2);
  });
  it('reports a concurrent duplicate as CONFLICT while the first is running', async () => {
    const svc = get(IdempotencyService);
    const slow = svc.execute('s', key, { a: 1 }, async () => {
      await new Promise((r) => setTimeout(r, 150));
      return { status: 200, body: {} };
    });
    await new Promise((r) => setTimeout(r, 30));
    await expect(
      svc.execute('s', key, { a: 1 }, async () => ({ status: 200, body: {} })),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await slow;
  });
  it('stores nothing when the handler fails, so the same key can be retried', async () => {
    const svc = get(IdempotencyService);
    let calls = 0;
    await expect(
      svc.execute('s', key, {}, async () => {
        calls += 1;
        throw new Error('db down');
      }),
    ).rejects.toThrow('db down');
    const ok = await svc.execute('s', key, {}, async () => {
      calls += 1;
      return { status: 200, body: { ok: true } };
    });
    expect(calls).toBe(2);
    expect(ok.replayed).toBe(false);
  });
  it('treats an expired key as new and purges expired rows', async () => {
    const svc = get(IdempotencyService);
    let calls = 0;
    const h = async () => {
      calls += 1;
      return { status: 200, body: {} };
    };
    await svc.execute('s', key, {}, h);
    await owner.query(`UPDATE idempotency_key SET expires_at = now() - interval '1 minute'`);
    await svc.execute('s', key, {}, h);
    expect(calls).toBe(2);
    await owner.query(`UPDATE idempotency_key SET expires_at = now() - interval '1 minute'`);
    expect(await svc.purgeExpired()).toBe(1);
  });
  it('validates the Idempotency-Key header', () => {
    const svc = get(IdempotencyService);
    expect(() => svc.requireKey(undefined)).toThrow(AppError);
    expect(() => svc.requireKey(undefined)).toThrow(
      expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REQUIRED' }),
    );
    expect(() => svc.requireKey('not-a-uuid')).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    );
    expect(svc.requireKey(key.toUpperCase())).toBe(key);
  });
});

describe('audit, flags and settings', () => {
  it('writes audit rows with the INSERT-only role and redacts sensitive snapshot fields', async () => {
    const requestId = '0198a000-0000-7000-8000-0000000000bb';
    await get(AuditService).record({
      actorType: 'ADMIN',
      actorId: 'a1',
      action: 'PROFILE_APPROVED',
      entityType: 'Profile',
      entityId: 'p1',
      outcome: 'OK',
      requestId,
      before: { status: 'IN_REVIEW', mobile: '+919876543210' },
      after: { status: 'PUBLISHED', nested: { email: 'a@b.com', city: 'Pune' } },
    });
    const row = (await owner.query('SELECT * FROM audit_log WHERE request_id=$1', [requestId]))
      .rows[0];
    expect(row.action).toBe('PROFILE_APPROVED');
    expect(row.before).toEqual({ status: 'IN_REVIEW', mobile: '[REDACTED]' });
    expect(row.after).toEqual({
      status: 'PUBLISHED',
      nested: { email: '[REDACTED]', city: 'Pune' },
    });
    expect(JSON.stringify(row)).not.toContain('+919876543210');
  });
  it('feature flags default to off and update immediately for the caller', async () => {
    const flags = get(FeatureFlagService);
    expect(await flags.isEnabled('verification_badge')).toBe(false);
    await flags.set('verification_badge', true);
    expect(await flags.isEnabled('verification_badge')).toBe(true);
    await flags.set('verification_badge', false);
    expect(await flags.isEnabled('verification_badge')).toBe(false);
  });
  it('stores settings and resolves lookup labels with an English fallback', async () => {
    const settings = get(SettingsService);
    const prisma = get(PrismaService);
    await settings.set('pilot.invite_only', { enabled: true });
    expect(await settings.get('pilot.invite_only')).toEqual({ enabled: true });
    expect(await settings.get('missing')).toBeNull();
    await prisma.lookupValue.createMany({
      data: [
        {
          category: 'diet',
          code: 'veg',
          labels: { en: 'Vegetarian', mr: 'शाकाहारी' },
          sortOrder: 1,
        },
        { category: 'diet', code: 'nonveg', labels: { en: 'Non-vegetarian' }, sortOrder: 2 },
      ],
    });
    expect(await settings.lookup('diet', 'mr')).toEqual([
      { code: 'veg', label: 'शाकाहारी' },
      { code: 'nonveg', label: 'Non-vegetarian' },
    ]);
  });
});
