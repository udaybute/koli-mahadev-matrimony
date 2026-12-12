import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import type { TxClient } from './tx.js';

export interface OutboxRow {
  id: string;
  aggregate_type: string;
  aggregate_id: string;
  type: string;
  payload: unknown;
  attempts: number;
}

export interface AuditRow {
  actorType: string;
  actorId?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  outcome: string;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
  ipPrefix?: string | null;
  requestId?: string | null;
}

/** The only code in this module that touches Prisma (architecture.md §6). */
@Injectable()
export class SystemRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(fn: (tx: TxClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  // ---- feature flags and settings
  findFlag(key: string): Promise<{ enabled: boolean } | null> {
    return this.prisma.featureFlag.findUnique({ where: { key }, select: { enabled: true } });
  }
  upsertFlag(key: string, enabled: boolean): Promise<unknown> {
    return this.prisma.featureFlag.upsert({
      where: { key },
      create: { key, enabled },
      update: { enabled },
    });
  }
  async findSetting(key: string): Promise<unknown> {
    return (await this.prisma.systemSetting.findUnique({ where: { key } }))?.value ?? null;
  }
  upsertSetting(key: string, value: Prisma.InputJsonValue, updatedBy?: string): Promise<unknown> {
    return this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value, updatedBy: updatedBy ?? null },
      update: { value, updatedBy: updatedBy ?? null },
    });
  }
  listLookup(category: string): Promise<{ code: string; labels: unknown; sortOrder: number }[]> {
    return this.prisma.lookupValue.findMany({
      where: { category, active: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      select: { code: true, labels: true, sortOrder: true },
    });
  }

  // ---- outbox
  appendOutbox(
    tx: TxClient,
    e: {
      aggregateType: string;
      aggregateId: string;
      type: string;
      payload: Prisma.InputJsonValue;
      availableAt?: Date;
    },
  ): Promise<{ id: string }> {
    return tx.outboxEvent.create({
      data: {
        aggregateType: e.aggregateType,
        aggregateId: e.aggregateId,
        type: e.type,
        payload: e.payload,
        availableAt: e.availableAt ?? new Date(),
      },
      select: { id: true },
    });
  }
  /** Claims due, unpublished rows. Concurrent relays skip rows another relay has locked. */
  claimOutbox(tx: TxClient, limit: number): Promise<OutboxRow[]> {
    return tx.$queryRaw<OutboxRow[]>`
      SELECT id, aggregate_type, aggregate_id, type, payload, attempts
      FROM outbox_event
      WHERE published_at IS NULL AND available_at <= now()
      ORDER BY available_at, id
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED`;
  }
  async markOutboxPublished(tx: TxClient, id: string): Promise<void> {
    await tx.outboxEvent.update({
      where: { id },
      data: { publishedAt: new Date(), lastError: null },
    });
  }
  async markOutboxFailed(
    tx: TxClient,
    id: string,
    attempts: number,
    error: string,
    delaySeconds: number,
  ): Promise<void> {
    // The retry time uses the database clock, the same clock claimOutbox compares against.
    await tx.$executeRaw`
      UPDATE outbox_event
      SET attempts = ${attempts},
          last_error = ${error.slice(0, 500)},
          available_at = now() + make_interval(secs => ${delaySeconds}::double precision)
      WHERE id = ${id}::uuid`;
  }
  countPendingOutbox(): Promise<number> {
    return this.prisma.outboxEvent.count({ where: { publishedAt: null } });
  }

  // ---- idempotency
  async insertIdempotency(
    scope: string,
    key: string,
    requestHash: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    const rows = await this.prisma.$executeRaw`
      INSERT INTO idempotency_key (id, scope, key, request_hash, status, expires_at)
      VALUES (gen_random_uuid(), ${scope}, ${key}, ${requestHash}, 'IN_PROGRESS',
              now() + make_interval(secs => ${ttlSeconds}::double precision))
      ON CONFLICT (scope, key) DO NOTHING`;
    return rows === 1;
  }
  findIdempotency(scope: string, key: string) {
    return this.prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
  }
  async completeIdempotency(
    scope: string,
    key: string,
    status: number,
    body: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.idempotencyKey.update({
      where: { scope_key: { scope, key } },
      data: { status: 'COMPLETED', responseStatus: status, responseBody: body },
    });
  }
  async deleteIdempotency(scope: string, key: string): Promise<void> {
    await this.prisma.idempotencyKey.deleteMany({ where: { scope, key } });
  }
  /** Deletes the key only if it has expired (database clock). Returns true if it was removed. */
  async deleteIdempotencyIfExpired(scope: string, key: string): Promise<boolean> {
    const rows = await this.prisma.$executeRaw`
      DELETE FROM idempotency_key
      WHERE scope = ${scope} AND key = ${key} AND expires_at <= now()`;
    return rows > 0;
  }
  async purgeExpiredIdempotency(): Promise<number> {
    return this.prisma.$executeRaw`DELETE FROM idempotency_key WHERE expires_at <= now()`;
  }

  // ---- audit (INSERT only; the application role has no SELECT on audit_log)
  async insertAudit(a: AuditRow, db: Pick<TxClient, '$executeRaw'> = this.prisma): Promise<void> {
    await db.$executeRaw`
      INSERT INTO audit_log (actor_type, actor_id, action, entity_type, entity_id, outcome, reason, before, after, ip_prefix, request_id)
      VALUES (${a.actorType}, ${a.actorId ?? null}, ${a.action}, ${a.entityType ?? null}, ${a.entityId ?? null},
              ${a.outcome}, ${a.reason ?? null}, ${a.before === undefined ? null : JSON.stringify(a.before)}::jsonb,
              ${a.after === undefined ? null : JSON.stringify(a.after)}::jsonb, ${a.ipPrefix ?? null}, ${a.requestId ?? null})`;
  }
}
