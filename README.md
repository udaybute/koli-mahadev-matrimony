# Koli Mahadev Matrimony

A Community. A Tradition. A Lifetime Connection.

Matrimony platform for adult Koli Mahadev members and families, in English, Marathi and Hindi.
Planning documents are in [`docs/`](docs/). This README covers running the code (Milestone 1: Foundation).

## What is in the repo

| Path                                                      | What it is                                                                       |
| --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `apps/web`                                                | Next.js website (English, Marathi, Hindi)                                        |
| `apps/api`                                                | NestJS API (`main.ts`) and background worker (`worker.ts`), Prisma, system tools |
| `packages/ui`                                             | Design tokens and shared components                                              |
| `packages/validation`                                     | Zod schemas and the API contract registry                                        |
| `packages/api-client`                                     | Typed API client generated from the contract                                     |
| `packages/i18n`                                           | Message catalogues (`en`, `mr`, `hi`)                                            |
| `packages/constants`, `packages/types`, `packages/config` | Shared constants, types, TypeScript and ESLint settings                          |
| `infra`                                                   | Docker Compose for local Postgres, Redis, MinIO and Mailpit                      |

## First-time setup

Run everything in the **Ubuntu terminal** (Windows) or Terminal (Mac), inside the project folder.
Your machine must already have Git, Node 24, pnpm and Docker (see `docs/vscode-setup-guide.md`).

```bash
cd ~/projects/koli-mahadev-matrimony
```

1. Use the project's Node version (reads `.node-version`):

   ```bash
   fnm use
   node -v
   ```

   Expected: `v24.x.x`. If fnm asks to install it, answer yes.

2. Install packages (this also downloads Prisma's engine, so it needs internet):

   ```bash
   pnpm install
   ```

3. Create your local settings file with freshly generated secrets:

   ```bash
   pnpm setup:env
   ```

4. Start the local services (Postgres, Redis, MinIO, Mailpit):

   ```bash
   pnpm infra:up
   ```

   Check that they are healthy (wait up to a minute on the first run while images download):

   ```bash
   docker compose -f infra/docker-compose.yml ps
   ```

   `postgres` and `redis` should say `healthy`. `minio-init` exits by itself after creating the buckets.

5. Generate the database client and create the tables:

   ```bash
   pnpm db:generate
   pnpm db:migrate
   pnpm db:status
   ```

   Expected from `db:status`: `Database schema is up to date!`

6. Check that migrations and `schema.prisma` agree (this is the check I could not run for you):

   ```bash
   pnpm db:drift
   ```

   Expected: `No difference detected.` If it prints SQL instead, copy the whole output to Claude.

## Run the project

```bash
pnpm dev
```

This starts the API and the website with auto-reload. Open:

| What                         | Address                                                                   |
| ---------------------------- | ------------------------------------------------------------------------- |
| Website                      | http://localhost:3000                                                     |
| API health                   | http://localhost:4000/health/ready                                        |
| API documentation (Swagger)  | http://localhost:4000/api/docs                                            |
| Test email inbox (Mailpit)   | http://localhost:8025                                                     |
| File storage console (MinIO) | http://localhost:9001 (user `kmm_minio`, password `kmm_minio_dev_secret`) |

The background worker (sends queued events) runs in a second terminal:

```bash
pnpm --filter @kmm/api dev:worker
```

Stop with **Ctrl + C**. Stop the Docker services with `pnpm infra:down` (data is kept) or wipe all data with `pnpm infra:reset`.

## Check everything works

Keep `pnpm infra:up` running. Then:

```bash
pnpm format:check
pnpm check:i18n
pnpm check:arch
pnpm check:arch:selftest
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Browser tests (once per machine, install the browser; then build before running):

```bash
pnpm --filter @kmm/web exec playwright install chromium
pnpm build
pnpm --filter @kmm/web e2e
```

Expected: every command ends without errors. `pnpm test` includes database and Redis tests, so Docker must be running.

## Everyday commands

| Command                                  | What it does                                                          |
| ---------------------------------------- | --------------------------------------------------------------------- |
| `pnpm dev`                               | Run API and website with auto-reload                                  |
| `pnpm format`                            | Format all files                                                      |
| `pnpm --filter @kmm/api-client generate` | Regenerate `openapi.json` and typed client after changing `routes.ts` |
| `pnpm db:migrate:dev` (in `apps/api`)    | Create a new migration while developing the schema                    |

## Troubleshooting

| Problem                                                         | What to do                                                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `Invalid configuration: ... DATABASE_URL` when starting the API | Run `pnpm setup:env`, and make sure `.env` is in the project root                                          |
| `ECONNREFUSED 127.0.0.1:5432` or `:6379`                        | The Docker services are not running. Run `pnpm infra:up`                                                   |
| `port is already allocated`                                     | Another program uses that port (often a Windows PostgreSQL on 5432). Stop it                               |
| `permission denied for table ...` in tests                      | The database was created before the role script existed. Run `pnpm infra:reset`, then repeat steps 4 and 5 |
| Prisma cannot download its engine                               | Check your internet connection, then run `pnpm install` again                                              |
| Playwright says the browser is missing                          | Run `pnpm --filter @kmm/web exec playwright install chromium`                                              |
| `Unsupported engine` warning                                    | Run `fnm use` to switch to Node 24                                                                         |
| Peer dependency warning about `typescript@^5.x`                 | Expected (ADR-023); the generator works with TypeScript 6                                                  |

## Decisions

Decision records: `docs/decision-log.md` (ADR-001 to 021) and `docs/adr/m1-spike-decisions.md` (ADR-022 to 026).
