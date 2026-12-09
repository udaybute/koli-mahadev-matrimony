import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

export const OWNER_URL =
  process.env.TEST_DATABASE_URL_OWNER ??
  'postgresql://kmm_owner:kmm_owner_dev@localhost:5432/kmm_test';
export const APP_URL =
  process.env.TEST_DATABASE_URL_APP ?? 'postgresql://kmm_app:kmm_app_dev@localhost:5432/kmm_test';

const MIGRATIONS_DIR = join(import.meta.dirname, '../../prisma/migrations');

/** Applies every migration.sql in order, like `prisma migrate deploy` (without its bookkeeping table). */
export async function resetAndMigrate(): Promise<void> {
  const owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
  try {
    await owner.query('DROP SCHEMA IF EXISTS public CASCADE');
    await owner.query('CREATE SCHEMA public');
    const dirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const dir of dirs) {
      await owner.query(readFileSync(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8'));
    }
  } finally {
    await owner.end();
  }
}
