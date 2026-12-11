import { Injectable } from '@nestjs/common';
import type { CurrentConsentsResponse } from '@kmm/validation';
import { ConsentRepository } from '../data/consent.repository.js';

@Injectable()
export class ConsentService {
  constructor(private readonly repo: ConsentRepository) {}

  async current(): Promise<CurrentConsentsResponse> {
    const rows = await this.repo.current();
    return {
      consents: rows.map((r) => ({
        id: r.id,
        type: r.type,
        locale: r.locale,
        version: r.version,
        contentHash: r.content_hash,
        effectiveAt: r.effective_at.toISOString(),
      })),
    };
  }
}
