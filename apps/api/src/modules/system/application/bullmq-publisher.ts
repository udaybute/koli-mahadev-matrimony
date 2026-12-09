import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import {
  DOMAIN_EVENTS_QUEUE,
  type EventPublisher,
  type PublishedEvent,
} from './outbox-publisher.js';

function connectionFromUrl(url: string): {
  host: string;
  port: number;
  db: number;
  username?: string;
  password?: string;
  tls?: object;
} {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    db: Number(u.pathname.slice(1) || 0),
    ...(u.username ? { username: decodeURIComponent(u.username) } : {}),
    ...(u.password ? { password: decodeURIComponent(u.password) } : {}),
    ...(u.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}

/**
 * Publishes to the `domain-events` queue. The job id is the event id, so a republish after a
 * relay crash is deduplicated by BullMQ while the job still exists; consumers also dedupe by eventId.
 */
@Injectable()
export class BullEventPublisher implements EventPublisher, OnApplicationShutdown {
  private readonly queue: Queue;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.queue = new Queue(DOMAIN_EVENTS_QUEUE, {
      connection: connectionFromUrl(config.REDIS_URL),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 1000,
        removeOnFail: false,
      },
    });
  }

  async publish(event: PublishedEvent): Promise<void> {
    await this.queue.add(event.type, event, { jobId: event.id });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }
}
