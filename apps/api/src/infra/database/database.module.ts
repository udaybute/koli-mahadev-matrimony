import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../../config/env.js';

export const PG_POOL = Symbol('PG_POOL');

export function createPgPool(connectionString: string): pg.Pool {
  return new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    // Prisma's pg adapter reads timestamptz assuming a UTC session. Force it here so a
    // role/database-level timezone can never shift stored instants. Business-date logic
    // must convert explicitly with AT TIME ZONE 'Asia/Kolkata'.
    options: '-c timezone=UTC',
  });
}

@Injectable()
class PoolLifecycle implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/** One shared pg pool; the Prisma client (M1 step 5) uses it through the pg adapter. */
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => createPgPool(config.DATABASE_URL),
    },
    PoolLifecycle,
  ],
  exports: [PG_POOL],
})
export class DatabaseModule {}
