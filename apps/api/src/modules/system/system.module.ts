import { Module } from '@nestjs/common';
import { AuditService } from './application/audit.service.js';
import { BullEventPublisher } from './application/bullmq-publisher.js';
import { CryptoService } from './application/crypto.service.js';
import { FeatureFlagService } from './application/feature-flag.service.js';
import { IdempotencyService } from './application/idempotency.service.js';
import { OutboxRelayService } from './application/outbox-relay.service.js';
import { EVENT_PUBLISHER } from './application/outbox-publisher.js';
import { OutboxService } from './application/outbox.service.js';
import { SettingsService } from './application/settings.service.js';
import { SystemRepository } from './data/system.repository.js';
import { HealthController } from './health/health.controller.js';
import { HealthService } from './health/health.service.js';

@Module({
  controllers: [HealthController],
  providers: [
    HealthService,
    SystemRepository,
    CryptoService,
    AuditService,
    FeatureFlagService,
    SettingsService,
    OutboxService,
    IdempotencyService,
    OutboxRelayService,
    { provide: EVENT_PUBLISHER, useClass: BullEventPublisher },
  ],
  exports: [
    CryptoService,
    AuditService,
    FeatureFlagService,
    SettingsService,
    OutboxService,
    IdempotencyService,
    OutboxRelayService,
  ],
})
export class SystemModule {}
