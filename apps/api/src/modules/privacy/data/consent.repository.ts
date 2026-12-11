import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

export interface ConsentVersionRow {
  id: string;
  type: 'TERMS' | 'PRIVACY' | 'COMMUNITY_DECLARATION' | 'AGE_DECLARATION';
  locale: 'en' | 'mr' | 'hi';
  version: number;
  content_hash: string;
  effective_at: Date;
}

@Injectable()
export class ConsentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The newest effective version of each (type, locale). Uses the database clock. */
  current(): Promise<ConsentVersionRow[]> {
    return this.prisma.$queryRaw<ConsentVersionRow[]>`
      SELECT DISTINCT ON (type, locale) id, type, locale, version, content_hash, effective_at
      FROM consent_version
      WHERE effective_at <= now()
      ORDER BY type, locale, version DESC`;
  }
}
