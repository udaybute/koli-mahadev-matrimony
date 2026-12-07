# Architecture — Koli Mahadev Matrimony

Status: proposed in Milestone 0; items marked **ADR-nnn** are recorded in `decision-log.md` and can be vetoed by the owner before Milestone 1 starts.

## 1. Principles

1. **Modular monolith**, not microservices (brief §6.2). Strong module boundaries so a module can be extracted later only if scale or team ownership justifies it.
2. **Privacy is enforced on the server, in one place.** Visibility, photo access, contact sharing and block rules live in policy/projection code that every endpoint, socket event, job and admin tool must go through. Hiding something in the UI is never the control.
3. **State machines in domain services, constraints in the database.** Valid transitions are coded once; uniqueness, age and pair rules are also database constraints so a bug or race cannot violate them.
4. **Everything that matters is idempotent** — payments, webhooks, jobs, message sends, interest actions.
5. **Reliable events:** domain changes and their events commit in one transaction (outbox); side effects (notifications, search projection, email, push) run asynchronously.
6. **Design intent over HTML:** UI is rebuilt as React components on the token system; Stitch HTML is a reference, never shipped.

## 2. System context

```mermaid
flowchart LR
  subgraph Clients
    W[Browser / PWA<br/>Next.js]
    A[Admin browser<br/>Next.js admin host]
    C[Capacitor shell<br/>evaluated in M18]
  end
  EDGE[Edge / reverse proxy<br/>path routing, TLS, WAF]
  subgraph App["Application tier (containers)"]
    WRK[apps/api — worker process<br/>BullMQ processors]
    WEB[apps/web<br/>Next.js SSR + static]
    API[apps/api — HTTP + Socket.IO<br/>NestJS]
  end
  subgraph Data
    PG[(PostgreSQL)]
    RD[(Redis<br/>queues, rate limits,<br/>socket adapter, cache)]
    S3[(Private object storage<br/>S3 or R2)]
  end
  subgraph Providers["Provider adapters"]
    SMS[SMS / OTP provider]
    MAIL[Email - SES]
    PUSH[Web Push / FCM later]
    PAY[Razorpay]
    SEN[Sentry]
  end
  W --> EDGE
  A --> EDGE
  C --> EDGE
  EDGE -->|/*| WEB
  EDGE -->|/api/v1, /socket.io| API
  WEB -->|server-side fetch| API
  API --> PG
  API --> RD
  API --> S3
  WRK --> PG
  WRK --> RD
  WRK --> S3
  WRK --> SMS
  WRK --> MAIL
  WRK --> PUSH
  API --> PAY
  PAY -->|signed webhooks| EDGE
  API -.errors.-> SEN
  WEB -.errors.-> SEN
```

`apps/api` has **two entry points from one codebase**: `main.ts` (HTTP + WebSocket) and `worker.ts` (queue processors and schedulers). They scale independently and share modules.

## 3. Version baseline

Observed on the npm registry from this workspace on **2026-12-05** (registry `latest` unless noted). *Observed is not the same as compatible* — Milestone 1 starts with a compatibility spike that installs the set, runs a hello-world of each, and commits the lockfile.

| Area | Package | Observed | Plan |
|---|---|---|---|
| Runtime | Node.js | 22.23 in this workspace | Target **Node 24 or 26** (both LTS as of 2026-12-07: 26 is the current Active LTS; 24 is in maintenance until 30 Apr 2028 — per endoflife.date). **Node 22 ends support on 30 Apr 2027**, so it is not a baseline for a new production project even though it is what this workspace runs. The M1 spike decides between 24 and 26 and the repo pins it in `.node-version`. Prisma needs `^20.19 \|\| ^22.12 \|\| >=24`, Next ≥ 20.9, Nest ≥ 20 |
| Package manager | pnpm | 10.28.0 installed; registry latest 12.26.0 | Pin exactly via `packageManager` (Corepack) after a quick install test |
| Monorepo | turbo | 2.11.13 | Use Turborepo |
| Language | TypeScript | latest 7.0.2; 6.0.3 is the last 6.x | **Pin 6.0.x.** `typescript-eslint` currently declares `typescript >=4.8.4 <6.1.0`, so TS 7 is not yet supported by our lint tooling |
| Lint | eslint | 10.16.0 | ESLint 10 + typescript-eslint |
| Web | next / react | 16.5.0 / 19.3.1 | App Router, React 19 |
| Styling | tailwindcss | 4.3.5 | v4 CSS-first `@theme` (see `design-system.md` §4) |
| UI | shadcn CLI | 4.24.1 | Primitives copied into `packages/ui`, restyled to tokens |
| i18n | next-intl | 4.16.3 | ADR-009 |
| Client data | @tanstack/react-query | 5.108.4 | Server-state cache |
| Validation | zod | 4.6.7 | ADR-005 |
| API | @nestjs/core | 12.6.3 | with cli 12.0.15, swagger 12.1.3, config 12.1.1, platform-socket.io 12.6.3 |
| ORM | prisma / @prisma/client | CLI `latest` tag = **8.0.0-rc.40 (release candidate)**; client `latest` = 7.10.1 | **Pin `prisma@7.10.1` + `@prisma/client@7.10.1` + `@prisma/adapter-pg@7.10.1`. Never `prisma@latest`.** Verify Prisma 7 specifics in the spike (config file, driver adapter, generator output path) |
| Queues | bullmq / ioredis | 6.7.12 / 6.1.1 | Use the ioredis version BullMQ itself requires |
| Realtime | socket.io | 4.8.4 | + Redis adapter |
| Images | sharp | 0.35.6 | Worker-side processing |
| Storage | @aws-sdk/client-s3 | 3.1185.0 | S3-compatible (S3 or R2) |
| Push | web-push | 4.0.0 | VAPID |
| Payments | razorpay | 2.9.8 | Behind adapter |
| Tests | vitest / @playwright/test | 5.1.2 / 1.65.2 | Unit + integration / e2e |

## 4. Repository structure

pnpm workspaces + Turborepo (brief §6.8). Prisma lives under the API app.

```text
koli-mahadev-matrimony/
├── apps/
│   ├── web/                     # Next.js: public site, member app, admin UI, PWA
│   └── api/                     # NestJS: HTTP + Socket.IO (main.ts) and workers (worker.ts)
│       └── prisma/              # schema.prisma, migrations/, seed/ (dev/demo only)
├── packages/
│   ├── ui/                      # tokens, primitives, composites, <Icon>, /_ui gallery
│   ├── validation/              # Zod schemas shared by web + api (ADR-005)
│   ├── types/                   # Shared TS types/enums derived from validation
│   ├── api-client/              # Generated OpenAPI types + thin fetch client + query hooks
│   ├── i18n/                    # en/mr/hi message catalogues, helpers, key-check script
│   ├── constants/               # Shared enums/limits (no secrets, no demo data)
│   └── config/                  # eslint, tsconfig, tailwind/postcss presets
├── docs/                        # this folder (+ adr/)
├── infra/                       # docker-compose (pg, redis, minio, mailpit), IaC when chosen
├── scripts/                     # one-off tooling (location import, token-parity, i18n check)
├── .github/workflows/           # ci.yml, e2e.yml, deploy-*.yml
├── pnpm-workspace.yaml · turbo.json · package.json · .env.example · README.md
```

Rule: `apps/*` may depend on `packages/*`; `packages/*` never depend on `apps/*`; `packages/validation` and `packages/constants` depend on nothing but Zod.

## 5. Frontend architecture (`apps/web`)

```text
apps/web/src/
├── app/
│   ├── [locale]/
│   │   ├── (public)/            # /, /about, /community, /faq, /contact, /blog/[slug], /membership …
│   │   ├── (auth)/              # /register, /register/verify, /register/eligibility, /login
│   │   └── (member)/            # authenticated shell
│   │       ├── onboarding/profile/[step]/
│   │       ├── dashboard/  discover/  profiles/[profileCode]/
│   │       ├── interests/  messages/[[...conversationId]]/  shortlist/
│   │       ├── notifications/  activity/
│   │       ├── membership/{checkout,history}/
│   │       └── settings/{profile,privacy,photos,contact-sharing,blocked,language,notifications,security,data,account}/
│   ├── admin/                   # admin host only (middleware-enforced), not locale-prefixed
│   ├── manifest.ts · sitemap.ts · robots.ts · not-found.tsx · error.tsx
│   └── _ui/                     # dev-only component gallery
├── features/<domain>/           # components/, hooks/, schemas/, api.ts — one folder per backend domain
├── components/                  # app-level compositions (shells, headers, cookie banner)
├── lib/                         # api client init, auth helpers, env, analytics-consent gate
├── i18n/                        # routing + request config
└── sw/                          # service worker source (ADR-015)
```

- **Rendering:** public pages are statically generated per locale (`generateStaticParams`) with ISR for CMS content; the member app is dynamic and mostly client-driven (TanStack Query) so a later Capacitor wrapper stays feasible; admin is dynamic and never cached.
- **API access:** no `fetch` in components. `packages/api-client` exposes typed services and hooks; one error handler maps API error codes to localized messages and toasts; server components forward the session cookie.
- **Forms:** react-hook-form + Zod resolvers using schemas from `packages/validation` (same schema on the API). Wizard autosave posts per-step drafts with debounce and an explicit "Saved / Saving… / Not saved" indicator; the **server's** save result drives that indicator.
- **Route protection:** `middleware.ts` does a cheap cookie-presence redirect; real authorization is the API's. Admin routes are served only on the admin host.
- **Locale routing:** every URL is prefixed (`/en`, `/mr`, `/hi`) so the default language can change later without breaking URLs (ADR-009). `hreflang` alternates on public pages.
- **Private images** are never routed through the Next image optimizer or a shared CDN cache; they are served by the API as short-lived signed URLs (`Cache-Control: private, no-store`).
- **PWA:** `manifest.ts`, hand-written service worker (ADR-015), install prompt after engagement, contextual push opt-in, offline page.

## 6. Backend architecture (`apps/api`)

```text
apps/api/src/
├── main.ts   worker.ts   app.module.ts
├── config/                      # typed, validated env (fails fast at boot)
├── common/                      # guards, interceptors, filters, pipes, correlation-id, pagination, idempotency, logging
├── infra/                       # prisma, redis, queues, storage, mail, sms, push, payment adapters, outbox
├── policies/                    # ProfileAccessPolicy, ProfileProjection, PhotoAccessPolicy, ConversationPolicy (shared, central)
└── modules/<name>/
    ├── <name>.module.ts
    ├── api/            # controllers + request/response DTOs (Zod-derived)
    ├── application/    # use-case services (orchestrate; own transactions)
    ├── domain/         # state machines, rules, value objects, events
    ├── data/           # repositories (the only code that touches Prisma for this module's tables)
    ├── jobs/           # BullMQ processors owned by the module
    └── index.ts        # the module's PUBLIC facade; nothing else may be imported from outside
```

Rules enforced by lint (`dependency-cruiser` or `eslint-plugin-boundaries`) and an architecture test:
- A module reads/writes **only its own tables**; other modules are reached through the exported facade.
- No circular module dependencies; cross-module workflows are orchestrated by an application service in the module that owns the workflow (e.g. `interests` calls `conversations.openFor(connection)`).
- Controllers never return Prisma models; every response goes through an explicit mapper into a DTO.

### 6.1 Request pipeline

`correlation-id` → security headers/CORS → rate limiter (Redis) → session auth guard → account-state guard (paused/suspended/deletion-pending) → permission/policy guard (admin RBAC or member ownership) → Zod validation pipe → controller → application service → domain rules → repository → response mapper → envelope interceptor → exception filter (stable error codes).

### 6.2 Authentication & sessions (ADR-003)

- Members: OTP → **opaque server-side session**. The token is 256-bit random, stored only as a hash in `user_session`, rotated on privilege change and periodically; sliding idle expiry plus absolute expiry; instantly revocable (settings page, "log out others", suspension). Web uses a `__Host-` prefixed `HttpOnly; Secure; SameSite=Lax` cookie; native later uses the same token in `Authorization: Bearer` from secure storage.
- CSRF: `SameSite=Lax` + required custom header + `Origin` check on unsafe methods.
- **WebSocket auth:** the client requests a **single-use, 30-second realtime ticket** over authenticated REST and presents it in the Socket.IO handshake. This works regardless of how the edge routes WebSocket traffic.
- Admins: separate `admin_user` table, email + Argon2id password + **TOTP MFA required**, separate session type, short idle timeout, separate host (ADR-004).

### 6.3 Authorization layers

1. **Route guard** — authenticated, account state allows the action, role/permission present (admin).
2. **Policy** — relationship-aware rules: `ProfileAccessPolicy.viewerTier(viewer, target)` → `OWNER | CONNECTION | MEMBER | NONE`, accounting for visibility, publication state, blocks, restrictions.
3. **Query scoping** — repositories take the already-resolved scope and never fetch rows the caller cannot see.
4. **Projection** — `ProfileProjection.project(viewer, target)` (which resolves the tier through the policy and the owner's settings) is the **only** way a profile leaves the API; it builds the four DTO tiers in `api-contracts.md` §2 field by field; the field × tier matrix is in `security-privacy.md` §3. Search, detail, interests, chat headers and admin views all use it.

### 6.4 Events, outbox, queues (ADR-007)

- Domain services append `OutboxEvent` rows in the **same transaction** as the state change.
- A relay (worker) claims rows with `FOR UPDATE SKIP LOCKED`, publishes to the `domain-events` queue and marks them published. Delivery is at-least-once; every consumer dedupes by `eventId`.
- Consumers: notification fan-out, search-projection updater, activity feed writer, analytics counters, audit mirror for sensitive events.
- Queues: `otp-delivery`, `domain-events`, `notifications`, `email`, `push`, `sms`, `media-processing`, `search-projection`, `webhooks-inbound`, `payments-reconcile` (repeatable), `scheduled` (reminders, expiry, retention purge, cleanup).
- Jobs carry **reference IDs only** (no PII, no OTPs, no message bodies). Retries with back-off and a ceiling; exhausted jobs stay in the failed set and raise an alert.

### 6.5 Realtime (Socket.IO)

Namespace `/realtime` (messages, notifications and list refreshes share one authenticated socket), Redis adapter, rooms `user:{id}` and `conv:{id}`. Join is allowed only when the connection is `ACTIVE` and neither side has blocked. Every `message.send` re-checks connection state and block state against the database, persists first (idempotent by `clientMsgId`), acknowledges the sender, then emits to the room. Offline recipients get a notification with a privacy-safe preview ("You have a new message"). Presence/typing indicators are optional and off by default.

### 6.6 Media pipeline (ADR-008)

1. `POST /me/photos/uploads` — checks quota and constraints, returns a presigned upload to a **quarantine** prefix with content-length and content-type conditions.
2. Client uploads, then `POST /me/photos/uploads/{uploadId}/complete` enqueues processing.
3. Worker validates by **magic bytes** (not extension), limits dimensions/pixels, auto-orients, **strips EXIF/GPS**, re-encodes, writes derivatives (thumb, card, full, tiny blurred placeholder) to the **private** bucket under random keys, deletes the quarantine object.
4. Photos stay `PENDING_REVIEW` until the profile review passes (checklist item "photographs meet guidelines").
5. `GET /media/photos/{photoId}/{variant}` runs `PhotoAccessPolicy` on **every** request and redirects to a signed URL valid ~60 s with `Cache-Control: private, no-store`. **Locked photos return a server-generated blurred thumbnail — never a CSS-blurred original.** Verification evidence uses a separate bucket/prefix, a stricter policy, view logging and no downloads.

### 6.7 Payments (ADR-014)

`PaymentGateway` interface (`createOrder`, `verifyPayment`, `verifyWebhook`, `refund`, `fetchPayment`) with a Razorpay implementation. Prices, discounts and tax are computed **server-side** from an immutable plan version. Flow: create order (idempotency key) → client checkout → client reports result → server verifies signature → **webhook is the source of truth** (raw-body signature check, store event with unique gateway event id, enqueue) → idempotent handler marks transaction/order, activates subscription in one transaction, writes outbox event. A reconciliation job re-queries gateway status for orders stuck in `PENDING`. A pending order blocks creating a duplicate order for the same plan (avoids double charging).

```mermaid
sequenceDiagram
  autonumber
  participant U as Member (web)
  participant API as API
  participant GW as Razorpay
  participant Q as Queue/Worker
  participant DB as PostgreSQL
  U->>API: POST /payments/quote (planVersionId, couponCode?)
  API-->>U: server-computed subtotal, discount, tax, total + quoteId
  U->>API: POST /payments/orders (quoteId, expectedTotalMinor) + Idempotency-Key
  API->>DB: recompute price, insert PaymentOrder(CREATED)
  API->>GW: create order
  API-->>U: orderId, gatewayOrderId, amount
  U->>GW: pay (UPI / card / netbanking)
  GW-->>U: result + signature
  U->>API: POST /payments/orders/{id}/confirm (signature)
  API->>GW: verify / fetch payment
  API-->>U: status PENDING or PAID (never "success" on redirect alone)
  GW->>API: webhook payment.captured (signed)
  API->>DB: store event (unique event id), enqueue
  Q->>DB: TX: order PAID, transaction CAPTURED, subscription ACTIVE, outbox SUBSCRIPTION_ACTIVATED
  Q->>U: notification + receipt (async)
```

### 6.8 Interest acceptance (the canonical transactional workflow)

```mermaid
sequenceDiagram
  autonumber
  participant R as Receiver
  participant API as API
  participant DB as PostgreSQL
  participant W as Worker
  R->>API: POST /interests/{id}/accept (Idempotency-Key)
  API->>DB: BEGIN
  API->>DB: SELECT interest FOR UPDATE (must be PENDING, receiver = caller)
  API->>DB: re-check blocks, both accounts ACTIVE, both profiles PUBLISHED
  API->>DB: interest → ACCEPTED + InterestEvent
  API->>DB: INSERT connection (canonical pair, unique) + conversation
  API->>DB: INSERT outbox INTEREST_ACCEPTED, CONNECTION_CREATED
  API->>DB: COMMIT
  API-->>R: connection summary (no phone/email)
  W->>DB: relay outbox → notify sender, activity feed, search-projection touch
```

### 6.9 Discovery (ADR-006)

PostgreSQL only in V1. A `profile_search_index` projection table (one row per discoverable profile; denormalized location ancestors, DOB, height, education level, occupation type, income range, lifestyle flags, `hasPhoto`, timestamps) is maintained by the `search-projection` consumer. Queries use composite and partial indexes, DOB-range predicates (no stored age), keyset pagination, and the viewer's block list. If query plans degrade at scale, the projection can feed OpenSearch later without API changes.

### 6.10 Cross-cutting

| Concern | Approach |
|---|---|
| Error model | Stable machine-readable codes + localized messages on the client; envelope in `api-contracts.md` |
| Pagination | Cursor (keyset) by default; offset only for small admin tables |
| Idempotency | `Idempotency-Key` header on payment, interest, contact, message-send and other create endpoints; stored with request hash and response |
| Rate limiting | Redis-backed per route class: OTP, auth, search, profile views, interest send, message send, contact request, report |
| Logging | Structured JSON, `requestId`/`userId` fields, redaction list (OTP, tokens, message bodies, mobile, email, DOB, payment data) |
| Observability | Sentry (web + api + worker), `/health/live` and `/health/ready` (DB, Redis, storage, queue depth), queue dashboards restricted to admins |
| Config | Zod-validated env, fails fast; secrets from a managed store; `.env.example` has placeholders only |
| Feature flags | `feature_flag` table + typed accessor (verification badge, visitors, recurring billing, name display mode…) |

## 7. Environments and deployment

Required environments: **local**, **staging/preview**, **production**. Local uses `infra/docker-compose.yml` (PostgreSQL, Redis, MinIO as S3, Mailpit); the SMS adapter has a console provider and the payment adapter a Razorpay **test-mode** configuration.

| Option | Shape | Pros | Cons |
|---|---|---|---|
| **A. Managed PaaS** | Web on a Next-friendly host; API + worker as containers on a container PaaS; managed Postgres + Redis; R2 or S3 | Lowest ops effort, fast staging, preview deployments | WebSocket/path-routing and cookie scope need care (web and API on different hosts → use the realtime ticket and an edge rewrite for `/api`); India-region availability varies by provider — verify |
| **B. AWS in Mumbai (ap-south-1)** | ECS Fargate (web, api, worker) behind ALB with path routing; RDS Postgres Multi-AZ; ElastiCache; S3; SES; Secrets Manager/KMS | One provider, India residency, same-origin routing, mature backup/restore | More setup and cost; needs IaC discipline |
| **C. Single VPS + Docker Compose** | One machine, Caddy/Nginx | Cheapest | You own patching, backups, HA — poor fit for payments + sensitive data in production |

**Recommendation:** use **A for staging** from Milestone 1 (cheap, quick feedback) and decide production between **B** and **A-with-India-region-managed-data-services** before M16 starts (OD-23), because the restore drill and load tests in M16 must run on the production stack. Whatever is chosen: automated Postgres backups with point-in-time recovery, a **tested restore drill** before pilot, separate buckets for public assets / member photos / verification evidence, and no secrets in the repo.

CI (GitHub Actions): install with frozen lockfile → lint → typecheck → unit/integration (Postgres + Redis service containers) → build → Prisma `migrate diff` check → i18n key check → token-parity test → dependency audit. E2E (Playwright) on PRs touching critical flows and nightly. Migrations run as a separate, controlled deploy step (never on app boot).

## 8. Testing architecture

| Level | Tooling | Focus |
|---|---|---|
| Unit | Vitest | OTP rules, age rule, interest state machine, visibility projection, consent rules, entitlement maths, webhook idempotency, RBAC |
| Integration | Vitest + real Postgres/Redis (service containers), Supertest | Registration/login, profile draft→submit→publish, discovery filters, interest→connection, chat authorization, block/report, photo access, payment confirmation, refunds, notification dispatch, export/deletion |
| Architecture | dependency-cruiser | Module boundaries, no Prisma outside `data/`, no cross-module table access |
| E2E | Playwright | New-user journey, login, search→interest→accept→chat, contact consent, privacy settings, admin review/moderation, payment in gateway sandbox |
| Visual QA | Playwright screenshots vs Stitch at 1440/1280/768/430/390/360 | Fonts, spacing, states, Marathi/Hindi overflow |
| Security | Authorization matrix tests (every endpoint × role/tier), dependency audit, secret scanning | See `security-privacy.md` §11 |

## 9. Known risks and Milestone 1 spikes

1. **Toolchain compatibility** (Next 16 + React 19 + Tailwind 4 + Nest 12 + Prisma 7.10 + TS 6.0 + ESLint 10 + Vitest 5): one spike, lockfile committed.
2. **Prisma 7 specifics** (config file, driver adapter, generator output, raw-SQL constraint workflow, `uuid(7)` support): validate with the identity tables and a hand-written partial-unique-index migration.
3. **Zod ↔ OpenAPI ↔ client generation** chain (ADR-005): prove one endpoint end-to-end (OTP request) before scaling it.
4. **Tailwind v4 token build** from `tokens.ts` with the token-parity test.
5. **Service worker rules** (ADR-015) with a test that private responses are never cached.
