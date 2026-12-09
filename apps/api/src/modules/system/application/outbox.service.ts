import { Injectable } from '@nestjs/common';
import { SystemRepository } from '../data/system.repository.js';
import type { TxClient } from '../data/tx.js';

export interface DomainEvent {
  aggregateType: string;
  aggregateId: string;
  type: string;
  /** Reference ids only. Never PII, OTPs or message bodies. */
  payload: Record<string, string | number | boolean | null>;
  availableAt?: Date;
}

@Injectable()
export class OutboxService {
  constructor(private readonly repo: SystemRepository) {}

  /** Call inside the same transaction as the state change (ADR-007). */
  append(tx: TxClient, event: DomainEvent): Promise<{ id: string }> {
    return this.repo.appendOutbox(tx, event);
  }
}
