# Implementation Roadmap

Milestones **M0–M18**. Each milestone is small enough to review, ships tested code, and ends with the report format required by brief Part 19. **No calendar dates are promised.** Sizes are relative effort (S < M < L) so that scope can be traded off; a measured velocity is available only after M1 and M2 are done, and dates will be proposed then.

This roadmap deliberately differs from the brief's Part 15 phase order in three places — see §2. Each is recorded in `decision-log.md` and can be vetoed.

## 1. Milestone summary

| M | Name | Size | Depends on | Decisions needed before starting (see `decision-log.md`) | In MVP |
|---|---|---|---|---|---|
| M0 | Audit and documentation | S | — | Approval of this audit | ✅ (this deliverable) |
| M1 | Foundation | L | M0 approved | OD-33 repo hosting, OD-23 staging host (can start without) | ✅ |
| M2 | Auth and onboarding | L | M1 | OD-01 SMS provider (console adapter until chosen), OD-02 default language, OD-29 SMS rules, OD-16 consent wording (placeholder text until counsel reviews) | ✅ |
| M3 | Reference data | M | M1 | OD-26 location source, OD-13 geography, OD-32 who curates community values | ✅ |
| M4 | Profile core | L | M2, M3 | OD-19 name display, OD-20 profile ID format, OD-22 family data, OD-34 gender options, OD-14 Kuldaivat | ✅ |
| M5 | Admin foundation | M | M1 | OD-25 admin host and MFA method | ✅ |
| M6 | Media and photos | L | M4, M5 | OD-12 storage, OD-06 photo requirement and eligibility | ✅ |
| M7 | Review and publication | M | M5, M6 | OD-05 publication policy, OD-03/04 verification (model only) | ✅ |
| M8 | Discovery | L | M7 | OD-07 free-plan entitlements, OD-31 visitors (deferred) | ✅ |
| M9 | Interests and connections | M | M8 | OD-21 re-send cool-down and reverse-pending policy | ✅ |
| M10 | Messaging, block and report | L | M9 | OD-30 message retention | ✅ |
| M11 | Contact sharing and photo access | M | M10 | — | ✅ |
| M12 | Notifications | L | M9 (M10 for message events) | OD-11 email provider | ✅ |
| M13 | Settings, privacy and data rights | M | M10, M12 | OD-28 account-state model, OD-16 retention and legal review | ✅ |
| M14 | Public site, CMS, support, SEO | M | M1 (content can start earlier) | OD-15 success stories, OD-27 domain/branding/legal entity | ✅ |
| M15 | PWA hardening | S | M12 | — | ✅ |
| M16 | Hardening and pilot readiness | M | M1–M15 | OD-18 analytics, OD-23 production hosting | ✅ **MVP cut line** |
| M17 | Membership and payments | L | M16 (may be pulled forward) | OD-07, OD-08, OD-09, OD-10, OD-27 | ❌ post-MVP by default |
| M18 | Capacitor evaluation | S | M16 | OD-17 | ❌ |

Parallelism: M3, M5 and M14 do not depend on the member journey and can run alongside M2/M4 if more than one stream is working. Within one stream the order above is the recommended sequence.

## 2. Deviations from the brief's phase order (Part 15)

| # | Brief | This plan | Reason |
|---|---|---|---|
| ADR-016 | Admin console in Phase 6, after profiles and discovery | **Admin auth, RBAC and the audit viewer move to M5, before review (M7)** | Profile publication requires a reviewer; a reviewer needs an authenticated, MFA-protected, audited admin surface. Building review first would mean building it twice or shipping it unprotected |
| ADR-014 | Payments in Phase 7, **before** the Phase 9 pilot (which includes "payment and webhook reconciliation tests") | **Payments after the pilot (M17)**, with a **free-plan entitlement stub in M8**; the payment tests move to M17 | Part 16 allows the full premium catalog and coupons to follow the core MVP, and OD-07–OD-10 (pricing, recurring billing, refunds, gateway) are unanswered and must not be invented. This is a judgement call, not something the brief instructs: M17 can be pulled forward at any time. The stub makes entitlement checks real from M8 so M17 only adds ways to *acquire* entitlements |
| ADR-021 | Verification workflow inside Phase 6 | **Verification data model in M7; workflow and badge post-MVP**, badge behind a flag that stays off | OD-03/04 (what qualifies someone as Koli Mahadev, what evidence, what the badge means) are unanswered; Part 17 says not to invent them and Part 16 lists "additional verification/document workflows" as phaseable |

Nothing in the brief's scope is dropped; every feature appears in exactly one milestone below.

## 3. Cross-cutting rules (apply to every milestone)

1. **Definition of done** is `product-requirements.md` §6 (brief Part 18). A milestone is not complete if any item is "later".
2. **Test pyramid** per `architecture.md` §8. Critical rules get unit tests *and* integration tests against real Postgres/Redis; every new endpoint gets success, unauthenticated, wrong-owner/tier and validation tests (`api-contracts.md` §10).
3. **No demo data in production code.** Dev seeds live in a separate folder and refuse to run when `NODE_ENV=production`.
4. **Migrations** reviewed as SQL; partial/expression indexes and CHECKs are hand-written migrations covered by the drift test.
5. **Localisation**: every user-visible string goes through next-intl from the first commit; the i18n key check runs in CI. Marathi and Hindi copy for legal, consent, security and payment text is flagged *needs native/legal review* rather than machine-translated and shipped.
6. **Design fidelity**: screens are rebuilt as components from `packages/ui` against the Stitch references **with the corrections in `design-audit.md`** (privacy contradictions, pre-checked boxes, jargon, contrast). Where design and brief disagree, the brief wins and the deviation is logged.
7. **Decision hygiene**: any new decision is written to `decision-log.md` in the same change; unresolved ones are listed in the milestone report instead of being guessed.
8. **Dependencies**: versions are pinned per ADR-002; upgrades are their own change with a green full suite.
9. **Report format at the end of every milestone** (brief Part 19): files created/changed · features completed · commands to run locally · tests executed and results (real output, not "should pass") · known issues and next milestone · decisions needing the product owner.

## 4. Milestones

### M0 — Audit and documentation *(this deliverable)*
- **Scope:** inspect the brief and the Stitch archive; produce the nine docs plus `design-audit.md`; propose repo structure; list open decisions.
- **Exit:** product owner approves or amends the docs and answers (or defers with a default) the decisions marked "before M1/M2".
- **Tests:** SQL constraints in `database-model.md` §5 executed against PostgreSQL 16; Mermaid diagrams render; cross-document counts and references checked.

### M1 — Foundation *(L)*
- **Scope**
  - pnpm + Turborepo monorepo exactly as `architecture.md` §4; shared `tsconfig`/ESLint/Prettier in `packages/config`.
  - `apps/web`: Next.js App Router shell with `[locale]` routing (EN/MR/HI), fonts, Tailwind v4 theme generated from `packages/ui/src/tokens/tokens.ts`, first shadcn/ui primitives restyled to tokens, `<Icon>` over a self-hosted Material Symbols subset, error/not-found/maintenance pages.
  - `apps/api`: NestJS shell (`main.ts` + `worker.ts`), config validation (Zod), logger with redaction, request-id, exception filter → error envelope, rate-limit module on Redis, Swagger in non-prod, health endpoints.
  - Data: Prisma 7.10.1 + `@prisma/adapter-pg`, first migration (system tables), raw-SQL migration workflow with drift test.
  - `system` module: feature flags, settings, lookup values, **outbox + relay worker**, **idempotency store**, **encryption/blind-index service** (key-id versioned), `audit` writer (append-only trigger + INSERT-only role).
  - `infra/docker-compose.yml` (Postgres, Redis, MinIO, Mailpit); `.env.example`; GitHub Actions CI as in `architecture.md` §7; Playwright smoke test; dependency-cruiser rules; token-parity test; `README` quick start.
  - **Spikes** (`architecture.md` §9): toolchain compatibility and lockfile; Prisma 7 specifics incl. `uuid(7)`; Zod → OpenAPI → client chain on one endpoint; Tailwind v4 token build; service-worker caching rule skeleton.
- **Tests:** token parity; encryption round-trip, key rotation and tamper detection; outbox at-least-once delivery and relay crash recovery; idempotency replay and mismatch; audit table rejects UPDATE/DELETE/TRUNCATE; config validation fails fast; architecture test fails on a deliberate forbidden import; health endpoints; web smoke at the three locales.
- **Exit:** `pnpm i && pnpm dev` runs web + API + worker locally from a clean clone; CI green; spike outcomes recorded as ADR updates; no feature code beyond the platform.
- **Risks:** toolchain versions moving faster than documentation (mitigation: pinned lockfile, spike first).

### M2 — Auth and onboarding *(L)*
- **Scope:** `auth`, `users`, `privacy` (consent only). OTP request/verify with anti-enumeration, CAPTCHA adapter, SMS adapter (`console` + the chosen provider when OD-01 is answered), signup session, eligibility (18+, Koli Mahadev member/family) that stores nothing on "No", consent versions and records with **unchecked** boxes, account + draft profile creation in one transaction, server-side sessions (hashed, rotating, `__Host-` cookie, CSRF), logout, fresh-OTP step-up, session/CSRF endpoints. Frontend: public auth screens `01_welcome`…`05_account_ready` desktop + mobile, three locales, all OTP states (invalid, expired, too many, network), 30 s resend timer.
- **Tests:** OTP lifecycle (expiry, single use, attempt cap, resend cooldown, rate limits per number/IP/device); **identical response and equalised timing for known/unknown numbers**; no OTP or number in logs (log-capture test); eligibility "No" leaves no row; consent cannot default true; session rotation, revocation, idle/absolute expiry; CSRF and Origin rejection; E2E new-user and returning-user journeys.
- **Exit:** a person can register and log in end-to-end in all three locales with the console SMS provider; real-SMS staging test only once OD-01/OD-29 are settled.

### M3 — Reference data *(M)*
- **Scope:** `locations` (hierarchy, trigram search, i18n names, import script, admin CRUD API), `community` values (controlled vocabulary, `PENDING_REVIEW` for "Other"), lookup categories; reference seeds separate from demo data. Cascading-select and combobox components in `packages/ui`.
- **Tests:** hierarchy integrity (no orphan, no cycle, type order); import idempotency; **trigram search on Marathi/Hindi names re-verified on the target database collation** (the Devanagari check in the audit passed on one local instance only); i18n fallback; admin permission checks stubbed until M5 and then enforced.
- **Exit:** every free-text location/community field in the Stitch wizard has a controlled source; import documented with data source and licence (OD-26).

### M4 — Profile core *(L)*
- **Scope:** `profiles`, `family`, `community` (profile side), `preferences`. Wizard steps 1–7 as autosaved drafts with `If-Match` versioning, server-computed completeness, `ProfileProjection` with the four DTO tiers (Owner and Preview now; Card/Full wired in M8/M9), partner preferences, privacy settings, profile preview, **age 18+ enforced in UI, service and database**, "Prefer not to say" options, profile-code generation per OD-20. Step progress ("Step 3 of 9") separated from completeness (audit A-21).
- **Tests:** age boundary (day before/after 18th birthday, `Asia/Kolkata`); partial drafts accepted, submit rules enforced later; stale `If-Match` → 412; forbidden-key sweep on Preview; projection key-set snapshots; completeness rules; DB CHECKs exercised; autosave failure UX (the "progress saved" claim must be true); E2E wizard resume on another device.
- **Exit:** a member can complete steps 1–7, leave, return and see exactly what they entered, with no data visible to anyone else.

### M5 — Admin foundation *(M)*
- **Scope:** `admin`, `rbac`, `audit` viewer. Separate admin identity (`AdminUser`, Argon2id, **mandatory TOTP**, lockout, invite-only), admin sessions, role/permission model with seeded roles, permission guard, **four-eyes approval requests** (role changes, exports, deletion processing, large refunds — model and endpoints added to the database and API docs in this milestone), audit viewer with filters, admin shell UI (desktop-first, mobile read-only views as designed), settings and feature-flag editor. **Admin sign-in and MFA screens are missing from the Stitch set** and are designed in this milestone to the same system.
- **Tests:** MFA enforced on every admin route; lockout and throttling; permission matrix test (every admin route × every role); audit row written for every state change and every sensitive view; cookie isolation between member and admin hosts; admin cannot call member endpoints and vice versa.
- **Exit:** the first admin can be created by a documented, audited bootstrap command (no default credentials anywhere).

### M6 — Media and photos *(L)*
- **Scope:** `media`. Presigned upload to quarantine, completion job, magic-byte validation, pixel/size limits, sharp re-encode with EXIF/GPS stripped, derivatives (`thumb`, `card`, `large`), **server-generated blurred thumbnail** for locked photos, authorised delivery endpoint with ≈ 60 s signed URLs, deletion of all derivatives. Wizard steps 8–9 (photos-privacy, preview & submit) with **unchecked** declarations; submit endpoint. Additional-photo UI (missing in Stitch) designed here.
- **Tests:** polyglot/renamed/oversized/decompression-bomb files rejected; EXIF GPS absent in output; locked state returns blurred pixels (pixel-difference test, not CSS); signed URL expiry; owner vs member vs blocked access; deletion removes every object; service worker never caches `/media/*`.
- **Exit:** a member can finish the wizard and submit; the submitted profile is `SUBMITTED` and invisible to everyone but the owner and reviewers.

### M7 — Review and publication *(M)*
- **Scope:** `profile-review` (queue, claim, checklist, approve / request changes / reject, internal notes), publication state machine (ADR-017: publication ≠ visibility ≠ account status), `ProfileChangeRequest` for moderated edits per OD-05, member-side review status and resubmit screens (missing in Stitch), **in-app notification skeleton** (review outcome), `verification` **data model only** (badge flag off). Reviewer sees what members cannot; each open is audited.
- **Tests:** state-machine legal/illegal transitions; concurrent claim → exactly one winner; approval is the only path to `PUBLISHED`; changes-requested loop; moderated-field edit on a published profile does not silently change what members see; audit completeness.
- **Exit:** end-to-end: register → fill → submit → reviewer approves → profile is `PUBLISHED` but still not visible anywhere until M8.

### M8 — Discovery *(L)*
- **Scope:** `discovery`, `shortlists`, `subscriptions` **free-plan stub**. `ProfileSearchIndex` projection maintained by the outbox consumer, dashboard, basic and advanced filters, sorts, keyset pagination, Profile-ID lookup (no name search), profile detail page (Preview tier), shortlist, saved searches per OD-07, entitlement service. Block/visibility anti-join is built in now (blocks arrive in M10).
- **Tests:** exclusion rules (unpublished, hidden, paused, suspended, blocked, under-18, own profile) each with a failing case; projection rebuild equals incremental result; **EXPLAIN-based index review on a seeded 100 k-profile dataset**, with p95 budgets recorded; cursor stability under inserts; unavailable-equivalence test; scraping limits; no exact DOB anywhere in responses.
- **Exit:** a published member can search, view and shortlist; response bodies pass the forbidden-key sweep.

### M9 — Interests and connections *(M)*
- **Scope:** `interests`, `conversations` (connection creation). Send / accept / decline / withdraw / seen, history, ADR-018 policy (reverse-pending, active-pair uniqueness, cool-down per OD-21), **acceptance in one transaction** creating `Connection` + `Conversation` + members, interest lists and detail, Card/Full DTO tiers wired.
- **Tests:** `interests` state machine; **concurrent reverse sends** and **concurrent accept/withdraw** (exactly one outcome, no orphan connection); idempotent retry; DB constraints from `database-model.md` §5; notification events emitted via outbox; accepting shares **no** contact data.
- **Exit:** two test members can connect; nothing but the conversation shell exists afterwards.

### M10 — Messaging, block and report *(L)*
- **Scope:** `messaging` (persistence, history, in-conversation search, read state, Socket.IO gateway with Redis adapter and ticket auth), `moderation` (blocks, reports, cases, restrictions, admin notes), moderation queue UI in admin, suspension tooling. Blocking closes conversation, removes from discovery/shortlist, revokes grants and photo access.
- **Tests:** ticket single-use and expiry; unauthorised join; delivery denied after block; duplicate `clientMsgId`; resync after disconnect; offline "Draft — Not Sent" behaviour; no message text in logs, queues, push, Sentry (capture test); report excerpt scoping; restricted-case access logging; rate limits.
- **Exit:** two members can chat in real time and recover from disconnects; either can block or report; a moderator can act, and every action is audited.

### M11 — Contact sharing and photo access *(M)*
- **Scope:** `contact-sharing` (request → per-field decision → grant → revoke, history, decryption only through `readGranted`), `media` photo-access requests and grants (`ON_APPROVAL` visibility), requester-side "shared contact" view (missing in Stitch).
- **Tests:** nothing pre-selected; mobile and email independent; decline keeps connection; revoke stops future display, history intact; blocked pair cannot request or read; grant uniqueness under concurrency; photo grant revocation changes the next request immediately; `Full` DTO contains contact value only when `GRANTED`.
- **Exit:** the full pre-connection → connection → consented-contact journey works end to end.

### M12 — Notifications *(L)*
- **Scope:** `notifications`, `email`. Preference matrix (category × channel) and quiet hours, in-app centre, activity feed, email via the provider adapter (SES per OD-11) with **EN/MR/HI templates** for the transactional set, Web Push subscription and delivery (contextual permission prompt, never at registration), delivery tracking, bounce/complaint handling, SMS only for essential security events.
- **Tests:** preference and quiet-hour suppression; essential security notices ignore marketing opt-outs; dedupe keys; retry/dead-letter; **lock-screen payloads contain no message text or names**; template rendering snapshots in three locales; push subscription rotation and revocation.
- **Exit:** a connection or review decision produces the right in-app, email and push notifications, respecting preferences.

### M13 — Settings, privacy and data rights *(M)*
- **Scope:** full settings area (account, visibility, photo privacy, contact-sharing history, blocked list, language, notifications, security, sessions, login activity, consent history, subscription placeholder), pause/hide per OD-28, mobile-number change with step-up OTP, `privacy` data-rights workflow (export, correction, deletion request with review), per-module `exportFor`/`eraseFor` hooks, purge scheduler, retention holds.
- **Tests:** export contains only the requester's data and expires; deletion tombstones the user, removes media derivatives and messages per policy, **retains** records under a retention duty with minimised linkage; re-OTP on every sensitive action; pause/hide effects match the state table in OD-28; erase-then-restore-from-backup procedure documented.
- **Exit:** every FR-SET requirement demonstrable; counsel review of retention rules scheduled (OD-16).

### M14 — Public site, CMS, support, SEO *(M)*
- **Scope:** homepage and public pages in EN/MR/HI, `content` CMS (draft/publish, sanitised blocks), FAQ, blog, help, legal documents with versions (**published only after counsel review flag**), success stories with participant consent, Sage Valmiki heritage section (transparent art needed), support tickets and guest contact form, cookie-consent banner with non-essential tracking off by default, sitemap/robots/hreflang/canonical/OG/JSON-LD, 404/500/maintenance/offline pages. Copy corrected per audit (no "Verified", no "Match", no unverifiable claims).
- **Tests:** no private route is indexable or in the sitemap; hreflang reciprocity; JSON-LD validates and only states true facts; cookie banner blocks analytics before consent; CMS sanitisation (script/HTML injection) tests; success story cannot publish without consents; Lighthouse accessibility/SEO budgets on key pages.
- **Exit:** public site is shippable with placeholder legal text clearly marked *draft — pending legal review* (never presented as final).

### M15 — PWA hardening *(S)*
- **Scope:** manifest and icons (needs logo — OD-27), small hand-written service worker (ADR-015), offline shell page, install prompt, update flow.
- **Tests:** automated check that private URL patterns are never cached or served from cache; offline shows a safe page; no payment or OTP screens work offline; stale-service-worker upgrade test.
- **Exit:** installable on Android Chrome and iOS Safari home-screen, with the cache rules proven by test.

### M16 — Hardening and pilot readiness *(M)* — **MVP cut line**
- **Scope:** security review against `security-privacy.md` §11 (authorization matrix over every endpoint and tier, dependency audit, secret scan, header/CSP check, ZAP-style scan on staging, third-party/penetration review recommended before public launch), performance pass on search and chat, accessibility audit (WCAG 2.2 AA on all journeys, three locales), visual QA at 1440/1280/768/430/390/360, **backup/restore drill** with measured recovery, load test of OTP/search/chat, runbooks (incident, SMS outage, queue backlog, key rotation, admin offboarding), basic aggregated analytics with small-cell suppression, production hosting decision executed (OD-23), pilot invite flow.
- **Tests:** the full e2e suite on staging; chaos-lite checks (Redis restart, worker crash, SMS provider failure); restore drill result recorded.
- **Exit:** *pilot gate* — all P0 findings from the audit closed, no open critical/high security issue, restore drill passed, legal pages reviewed, counsel sign-off on retention and consent wording, product owner go.

### M17 — Membership and payments *(L, post-MVP by default)*
- **Scope:** `subscriptions` (full), `payments`, `refunds`, `coupons`. Versioned plans, server-computed quote and total, Razorpay adapter (orders, signature verification, webhooks stored then processed, idempotent, reconciliation), receipts and tax invoices from the configured legal entity, checkout screens with corrected arithmetic (audit finding: ₹999 − ₹100 = ₹999), manual renewal by default, refund workflow completing only on gateway confirmation, admin plan/payment/refund/coupon consoles. **Contact sharing, safety and privacy stay free.**
- **Tests:** webhook replay, reorder and forged signature; double-click and double-tab order creation (partial unique index); payment `PENDING` stays pending until confirmed; entitlements activate only after verified payment; price mismatch → `PRICE_CHANGED`; refund over-capture impossible under concurrency; sandbox E2E.
- **Exit:** a test-mode payment upgrades entitlements; reconciliation finds and fixes a deliberately dropped webhook; finance review of invoices.

### M18 — Capacitor evaluation *(S)*
- **Scope:** time-boxed spike wrapping the PWA; evaluate push, secure storage for Bearer tokens, deep links, store policy for the content category; recommendation only.
- **Exit:** go/no-go note with scope and cost; nothing merged into the web app beyond what is needed to keep it wrappable.

## 5. MVP boundary and pilot

- **MVP = M1–M16.** A member can register, build a profile, be reviewed, discover others, express interest, connect, message, share contact by consent, block/report, manage privacy and data rights, and an admin team can review and moderate — without payments.
- **Pilot** = invite-only, small cohort, after the M16 gate; payments stay off. Learnings feed M17 priorities and the OD-07 pricing decision.
- Pulling **M17 forward** is possible once OD-07–OD-10 and OD-27 are answered; it depends only on M1, M2 and the entitlement stub from M8. It must not skip its security tests.

## 6. Dependency view

```mermaid
flowchart LR
  M0 --> M1
  M1 --> M2
  M1 --> M3
  M1 --> M5
  M1 --> M14
  M2 --> M4
  M3 --> M4
  M4 --> M6
  M5 --> M6
  M5 --> M7
  M6 --> M7
  M7 --> M8
  M8 --> M9
  M9 --> M10
  M9 --> M12
  M10 --> M11
  M10 --> M12
  M10 --> M13
  M12 --> M13
  M12 --> M15
  M11 --> M16
  M13 --> M16
  M14 --> M16
  M15 --> M16
  M16 --> M17
  M16 --> M18
```

## 7. Risks to the plan

| Risk | Effect | Mitigation |
|---|---|---|
| Decisions arrive late (SMS provider, retention/legal, pricing) | Blocked staging or launch | Console/adapter defaults let building continue; each decision is tied to a milestone in §1 and the decision log |
| Indian SMS registration (sender, templates) takes long | No real OTP in staging/pilot | Start provider onboarding at M1, not M2 |
| Fast-moving toolchain (Next 16, Nest 12, Prisma 7, TS 6) | Breaking changes mid-build | Pinned lockfile, M1 spike, upgrades as isolated changes |
| Marathi/Hindi text overflow and quality | Late visual defects, poor legal wording | Visual QA with real Devanagari copy from M2; native-speaker review gate for legal/consent/security text |
| Scraping of profiles | Privacy harm | Rate limits, lookup limits, no name search, no exact DOB, soft flags (M8), review in M16 |
| Design coverage gaps (admin sign-in, review states, additional photos, mobile settings/checkout) | Rework | Gaps are listed in `design-audit.md`; each is designed inside the milestone that needs it, to the existing system, and shown to the product owner in the milestone report |
| Moderation capacity at pilot | Review backlog erodes trust | Review SLA and queue-age metric in admin from M7; invite pacing during pilot |
