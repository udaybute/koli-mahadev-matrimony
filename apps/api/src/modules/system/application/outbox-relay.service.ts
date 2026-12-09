import { Inject, Injectable, Logger } from '@nestjs/common';
import { SystemRepository } from '../data/system.repository.js';
import { EVENT_PUBLISHER, type EventPublisher } from './outbox-publisher.js';

const MAX_BACKOFF_SECONDS = 15 * 60;

/**
 * Claims unpublished rows with FOR UPDATE SKIP LOCKED, publishes them, marks them published.
 * Delivery is at-least-once: if the process dies after publishing but before the commit, the row
 * is claimed again and republished. Consumers dedupe by event id (ADR-007).
 */
@Injectable()
export class OutboxRelayService {
  private readonly logger = new Logger(OutboxRelayService.name);

  constructor(
    private readonly repo: SystemRepository,
    @Inject(EVENT_PUBLISHER) private readonly publisher: EventPublisher,
  ) {}

  /** Returns how many events were published in this pass. */
  async runOnce(batchSize = 50): Promise<number> {
    return this.repo.transaction(async (tx) => {
      const rows = await this.repo.claimOutbox(tx, batchSize);
      let published = 0;
      for (const row of rows) {
        try {
          await this.publisher.publish({
            id: row.id,
            aggregateType: row.aggregate_type,
            aggregateId: row.aggregate_id,
            type: row.type,
            payload: row.payload,
          });
        } catch (err) {
          // Only publish failures are retried with backoff.
          const attempts = row.attempts + 1;
          const delay = Math.min(2 ** attempts, MAX_BACKOFF_SECONDS);
          await this.repo.markOutboxFailed(
            tx,
            row.id,
            attempts,
            err instanceof Error ? err.message : 'publish failed',
            delay,
          );
          this.logger.warn({ eventId: row.id, attempts }, 'Outbox publish failed; will retry');
          continue;
        }
        // A database error here must abort the transaction, so the row is claimed and
        // republished later (at-least-once). It must not be mistaken for a publish failure.
        await this.repo.markOutboxPublished(tx, row.id);
        published += 1;
      }
      return published;
    });
  }
}
