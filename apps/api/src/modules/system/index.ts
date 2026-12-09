/** Public facade of the system module. Other modules import from here and nowhere deeper. */
export { SystemModule } from './system.module.js';
export { CryptoService, CryptoError } from './application/crypto.service.js';
export { AuditService, redactForAudit } from './application/audit.service.js';
export {
  FeatureFlagService,
  FEATURE_FLAGS,
  type FeatureFlagKey,
} from './application/feature-flag.service.js';
export { SettingsService } from './application/settings.service.js';
export { OutboxService, type DomainEvent } from './application/outbox.service.js';
export { OutboxRelayService } from './application/outbox-relay.service.js';
export {
  IdempotencyService,
  hashRequest,
  type IdempotentResult,
} from './application/idempotency.service.js';
export type { TxClient } from './data/tx.js';
