import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/app-error.js';
import { SystemRepository } from '../data/system.repository.js';

const TTL_SECONDS = 24 * 60 * 60;
const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IdempotentResult {
  status: number;
  body: unknown;
}

/** Stable JSON: object keys sorted, so key order in the request body does not change the hash. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : 1,
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}
export const hashRequest = (body: unknown): string =>
  createHash('sha256').update(canonical(body)).digest('hex');

@Injectable()
export class IdempotencyService {
  constructor(private readonly repo: SystemRepository) {}

  /** Validates the Idempotency-Key header: required, a UUID, at most 64 characters (api-contracts §1). */
  requireKey(header: string | undefined): string {
    if (!header)
      throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required.');
    if (header.length > 64 || !KEY_PATTERN.test(header)) {
      throw new AppError('VALIDATION_FAILED', 'Idempotency-Key must be a UUID.', {
        fields: [{ path: 'Idempotency-Key', code: 'invalid_format' }],
      });
    }
    return header.toLowerCase();
  }

  /**
   * Same key + same body replays the stored response; same key + different body is
   * IDEMPOTENCY_KEY_REUSED; a concurrent duplicate is CONFLICT. Failed handlers store nothing,
   * so the client may retry with the same key.
   */
  async execute(
    scope: string,
    key: string,
    body: unknown,
    handler: () => Promise<IdempotentResult>,
  ): Promise<IdempotentResult & { replayed: boolean }> {
    const requestHash = hashRequest(body);
    for (let attempt = 0; attempt < 2; attempt++) {
      const inserted = await this.repo.insertIdempotency(scope, key, requestHash, TTL_SECONDS);
      if (inserted) return this.run(scope, key, handler);

      // Expiry is decided by the database clock, in one atomic statement.
      if (await this.repo.deleteIdempotencyIfExpired(scope, key)) continue;
      const existing = await this.repo.findIdempotency(scope, key);
      if (!existing) continue; // removed between the two statements: try again
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          'IDEMPOTENCY_KEY_REUSED',
          'This Idempotency-Key was used with a different request.',
        );
      }
      if (existing.status === 'COMPLETED' && existing.responseStatus !== null) {
        return { status: existing.responseStatus, body: existing.responseBody, replayed: true };
      }
      throw new AppError('CONFLICT', 'A request with this Idempotency-Key is still in progress.');
    }
    throw new AppError('CONFLICT', 'Could not reserve the Idempotency-Key.');
  }

  private async run(
    scope: string,
    key: string,
    handler: () => Promise<IdempotentResult>,
  ): Promise<IdempotentResult & { replayed: boolean }> {
    try {
      const result = await handler();
      await this.repo.completeIdempotency(
        scope,
        key,
        result.status,
        (result.body ?? null) as never,
      );
      return { ...result, replayed: false };
    } catch (err) {
      await this.repo.deleteIdempotency(scope, key);
      throw err;
    }
  }

  purgeExpired(): Promise<number> {
    return this.repo.purgeExpiredIdempotency();
  }
}
