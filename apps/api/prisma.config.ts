import { defineConfig } from 'prisma/config';

// Prisma 7 does not load .env by itself. Load the repo-level file when it exists.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url).pathname);
} catch {
  // No .env file: rely on the real environment (CI, production).
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // Migrations run as the owner role; the app runtime uses DATABASE_URL (least privilege).
    url: process.env.DATABASE_URL_MIGRATE ?? process.env.DATABASE_URL ?? '',
    // Only used by `migrate diff` / `migrate dev` (drift check). Needs CREATE DATABASE rights.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
