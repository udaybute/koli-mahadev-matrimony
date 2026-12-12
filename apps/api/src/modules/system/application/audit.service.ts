import { Injectable } from '@nestjs/common';
import { SystemRepository, type AuditRow } from '../data/system.repository.js';
import type { TxClient } from '../data/tx.js';

const SENSITIVE =
  /otp|password|token|secret|mobile|phone|email|dob|dateofbirth|address|income|body/i;

/** Replaces sensitive values in snapshots before they reach the audit log. */
export function redactForAudit(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object' || depth > 6) return value;
  if (Array.isArray(value)) return value.map((v) => redactForAudit(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      SENSITIVE.test(k) ? '[REDACTED]' : redactForAudit(v, depth + 1),
    ]),
  );
}

@Injectable()
export class AuditService {
  constructor(private readonly repo: SystemRepository) {}

  /** With `tx`, the audit row commits or rolls back together with the change it describes. */
  async record(entry: AuditRow, tx?: TxClient): Promise<void> {
    await this.repo.insertAudit(
      {
        ...entry,
        before: entry.before === undefined ? undefined : redactForAudit(entry.before),
        after: entry.after === undefined ? undefined : redactForAudit(entry.after),
      },
      tx,
    );
  }
}
