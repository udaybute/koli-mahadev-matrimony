import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import type pg from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Prisma client over the shared pg pool (Prisma 7 driver adapter).
 * Only a module's own repositories (data/) may use it (architecture.md §6).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    super({ adapter: new PrismaPg(pool) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
