# M1 spike decisions (ADR-022 to ADR-026)

Findings from the Milestone 1 compatibility spike, recorded as they were made. Each one changes or
refines an earlier decision in `docs/decision-log.md`. Versions were verified against the npm registry
on 2026-12-08; everything below was run on Node 24.23.0.

## ADR-022: Node 24 is the pinned runtime

- **Status:** accepted (refines ADR-002).
- **Decision:** `.node-version` is `24`; `engines.node` is `>=24`; CI reads `.node-version`.
- **Why:** Node 24 is supported until 30 Apr 2028. Every dependency in the stack accepts it. It is what the
  development laptop already runs, so the first run matches CI. Node 26 (Active LTS) also works with the
  stack's declared engines, but was not run in M1.
- **Consequence:** moving to Node 26 is a one-line change plus a CI run, planned before the 2028 end of life.

## ADR-023: Drop `nestjs-zod`; generate OpenAPI from a Zod contract registry

- **Status:** accepted (amends ADR-005).
- **Context:** `nestjs-zod@5.6.0` declares peers on Nest 10/11 only. This project runs Nest 12.
- **Decision:** `packages/validation` holds a route registry (`routes.ts`) written in Zod. `buildOpenApiDocument()`
  produces OpenAPI 3.1 using Zod 4's built-in `z.toJSONSchema`. `packages/api-client` runs `openapi-typescript`
  to produce `schema.d.ts` and wraps `openapi-fetch` in `createApiClient`. API request validation uses our own
  `ZodValidationPipe`.
- **Guards:** a test fails if the committed `openapi.json` differs from the registry; a contract test checks that
  every implemented GET route answers as documented; compile-time `@ts-expect-error` tests prove the client rejects
  wrong bodies, wrong locales and unknown paths.
- **Trade-off:** controllers do not generate OpenAPI by themselves. The registry must list each endpoint (one
  small entry). The contract test catches a documented endpoint that behaves differently.
- **Known warning:** `openapi-typescript@7.13.0` declares `typescript@^5.x`; we use 6.0.3. It generated correct
  output in the spike. Revisit when a release declares TypeScript 6.

## ADR-024: The API is ESM; shared packages stay CommonJS

- **Status:** accepted.
- **Context:** Nest 12 packages are ESM-only (`"type": "module"`).
- **Decision:** `apps/api` is ESM (`module: Node16`, `.js` import suffixes, `import.meta`). Workspace packages
  compile to CommonJS and are imported from ESM without problems on Node 24 (named exports verified).
- **Consequence:** Nest dependency injection needs runtime imports (`emitDecoratorMetadata`), so the
  `consistent-type-imports` lint rule is turned off for `apps/api` only. Tests use `unplugin-swc` to emit
  decorator metadata under Vitest. Development uses `nest start --watch`.

## ADR-025: Prisma 7.10.1 with hand-written SQL sections

- **Status:** accepted (refines ADR-004).
- **Decision:**
  - `prisma`, `@prisma/client`, `@prisma/adapter-pg` pinned to 7.10.1. Never `latest`.
  - The client uses the `prisma-client` generator (ESM, `.js` suffixes) into `apps/api/src/generated/prisma` (not committed).
  - Prisma runs on the shared `pg.Pool` through `@prisma/adapter-pg`.
  - Partial indexes use the `partialIndexes` preview feature, so `schema.prisma` and migrations agree.
  - Triggers, functions and grants are hand-written SQL appended to the migration. Convention: every migration
    grants privileges on its own tables to `kmm_app`; a test checks the privilege matrix.
  - `prisma.config.ts` loads `.env` itself (Prisma 7 does not) and uses `DATABASE_URL_MIGRATE` (owner role).
- **Not verified in the build sandbox:** Prisma's migration engine could not be downloaded there, so
  `prisma migrate deploy` and `prisma migrate diff` were not run. Tests apply the same SQL with a small helper.
  The first run on a developer machine and the CI job `db:migrate` + `db:drift` are the real verification.

## ADR-026: Local services sized for 8 GB

- **Status:** accepted.
- **Decision:** Docker Compose runs only Postgres 16, Redis 7, MinIO and Mailpit, each with a memory cap
  (about 930 MB in total). Redis uses `maxmemory-policy noeviction` because BullMQ requires it. Docker Engine runs
  inside WSL on Windows Home. Image tags for MinIO and Mailpit are `latest` until pinned in M16.
