# Decision Log

Two lists, both owned by the product owner:

1. **Architecture decisions (ADR-001 … 021)** — choices I am proposing. Each is *Proposed* and becomes *Accepted* when you do not veto it before Milestone 1 starts. Accepted ADRs are copied into `docs/adr/` as one short file each at the start of M1, and any later change is a new ADR that supersedes the old one.
2. **Open decisions (OD-01 … 34)** — questions that are yours to answer. OD-01 to OD-18 are the brief's Part 17 list, in the brief's order and not reworded in substance. OD-19 to OD-34 came out of this audit. Following brief Part 17, **none of them is answered by me**: each has a *build default* — a configurable placeholder that lets work continue — and a milestone by which an answer is needed.

Status words: **Proposed** (ADR awaiting veto) · **Accepted** · **Open** (OD awaiting an answer) · **Answered** · **Superseded**.

---

## 1. Architecture decisions

| ID | Decision | Why | Trade-off and consequence | Detail in |
|---|---|---|---|---|
| ADR-001 | **Modular monolith**; pnpm workspaces + Turborepo | Brief §6.2: one deployable, strong module boundaries, extractable later only if scale demands | Needs boundary discipline — enforced by dependency-cruiser, ESLint and an architecture test, not by convention | architecture §1, §4 |
| ADR-002 | **Version baseline**: `prisma`, `@prisma/client`, `@prisma/adapter-pg` pinned to **7.10.1** (never `prisma@latest`: the registry's CLI `latest` is 8.0.0-rc.40, a release candidate); **TypeScript 6.0.x** (typescript-eslint declares `<6.1.0`, so TS 7 is unsupported by our lint tooling); Next 16, React 19, Tailwind 4, Nest 12 as observed on 2026-12-05; **Node 24 or 26** per the M1 spike (both LTS; Node 22 reaches end of life on 30 Apr 2027, so it is not a baseline), pinned in `.node-version`; lockfile committed | Registry-latest is not the same as compatible | The observed list is a starting point only. M1 begins with a compatibility spike; upgrades are isolated changes with a green suite | architecture §3 |
| ADR-003 | **Opaque server-side sessions**: 256-bit random token stored only as a hash, rotating, revocable; web uses a `__Host-` `HttpOnly; Secure; SameSite=Lax` cookie, native later uses Bearer; WebSocket auth via a **single-use 30-second ticket**; CSRF = SameSite + custom header + Origin check | Instant revocation, safe on shared family phones, same token for web and native | A session lookup per request (Redis-cached); The CSRF token comes from `GET /me/session`, is tied to one login session and sent as `X-CSRF-Token` (built in M2) | architecture §6.2, api-contracts §1 |
| ADR-004 | **Separate admin identity**: own table, Argon2id + **mandatory TOTP**, own session type and cookie, short idle (20 min) and absolute (8 h) timeouts, separate host | An admin compromise must not be a member compromise; brief requires MFA | Admin sign-in/MFA screens do not exist in the design and must be designed (audit §3.3) | security §10 |
| ADR-005 | **Zod is the single schema source** (`packages/validation`) → ~~`nestjs-zod`~~ (dropped in M1, see ADR-023) → OpenAPI → generated typed client in `packages/api-client`; CI fails on an unreviewed `openapi.json` change | One definition for forms, API validation and client types | Version coupling between zod, nestjs-zod and the generator — proven on one endpoint in the M1 spike | api-contracts, architecture §9 |
| ADR-006 | **Postgres-only discovery** through a `profile_search_index` projection table; age filters are **date-of-birth range predicates** (no stored age); keyset pagination; OpenSearch only if plans degrade at scale | Simplest thing that meets V1 scale; projection can later feed a search engine unchanged | Index design must be proven by `EXPLAIN` on a 100 k-row seed in M8; the projection holds date of birth internally | architecture §6.9, database-model §6 |
| ADR-007 | **Transactional outbox + BullMQ**; `apps/api` has two entry points, `main.ts` (HTTP + WebSocket) and `worker.ts`; at-least-once delivery, consumers dedupe by event id; jobs carry reference IDs only | State change and its event cannot diverge; side effects never block requests | Eventual consistency for notifications and search; needs idempotent consumers | architecture §6.4 |
| ADR-008 | **Media pipeline**: quarantine → magic-byte validation → sharp re-encode with EXIF/GPS stripped → private bucket under random keys; signed URLs ≈ 60 s with `no-store`; **locked photos are a server-generated blurred thumbnail, never a CSS blur**; private images bypass the Next image optimizer and the service worker | Photos are the most sensitive public-facing data | No CDN caching of member photos; every image request hits the API's policy check | architecture §6.6, security §7 |
| ADR-009 | **next-intl with the locale prefix always present** (`/en`, `/mr`, `/hi`) | The default language (OD-02) can change later without breaking any URL; clean hreflang | Slightly longer URLs; `/` redirects by preference | design-audit §4 |
| ADR-010 | **UUIDv7 internal IDs**; members see only a **non-sequential profile code** | Index-friendly inserts; no growth leak or enumeration | Code format is OD-20 | database-model §1 |
| ADR-011 | **Material Symbols, self-hosted subset** behind one `<Icon>` component (lucide SVGs as a fallback) | Design fidelity without a runtime Google request | Maintain the allow-list of glyphs | design-system §5 |
| ADR-012 | **No new semantic colours**; warning/info reuse existing tokens with icon + text; **no dark mode in V1** | The design system defines none; avoids inventing a theme | Revisit after launch (OD-24) | design-system §1, §4 |
| ADR-013 | **App-level AES-256-GCM envelope encryption** (versioned key id) for mobile, email and MFA secrets, plus an **HMAC blind index** for lookup and uniqueness; keys from a managed secret store | Database or backup leakage must not expose contact data | Key rotation and recovery procedures are mandatory M1/M16 deliverables | database-model §1, §7 |
| ADR-014 | **Payments behind a `PaymentGateway` adapter**; V1 is fixed-duration with **manual renewal**; totals computed server-side from immutable plan versions; the **webhook is the source of truth**; **scheduled after the pilot (M17)** with a free-plan entitlement stub in M8 | Brief makes pricing, recurring billing, refunds and gateway open decisions (OD-07–10) | **Deviation from brief Part 15** (payments before pilot) — see §2 | architecture §6.7 |
| ADR-015 | **Small hand-written service worker** that caches only public static resources and public pages | A generic precache library defaults to caching more than we can allow | A test asserts private URLs are never cached or served from cache | architecture §5 |
| ADR-016 | **Admin auth, RBAC and the audit viewer are built in M5, before profile review** | Review needs an authenticated, audited reviewer surface | **Deviation from brief Part 15** (admin in Phase 6) — see §2 | implementation-roadmap §2 |
| ADR-017 | **Separate state models**: profile completeness, publication status, visibility, account status and verification are different things; limited-action restrictions are `AccountRestriction` rows, not a status value | Conflating them caused the design's hide/pause/deactivate overlap (audit A-19) | More enums; each has one owner and one state machine | product-requirements §3 |
| ADR-018 | **Interest policy**: sending is blocked while the other party's interest to you is pending (the UI offers *Accept*); at most one active interest per pair, enforced by a database index; configurable cool-down after a decline; terminal states never reopen; "New" is a `seenAt` flag | Prevents duplicates, races and harassment loops | Cool-down length is OD-21 | database-model §5 |
| ADR-019 | **Module layering**: eight layers, an in-layer order, ports in `common/ports/`, and cross-module authorization in an L8 composition layer (`apps/api/src/policies/`) | The first draft of the module map had upward dependencies that would have created import cycles; found and fixed in review | Slightly more indirection (ports); mechanically enforced | module-map §1 |
| ADR-020 | **Chat messages are protected by provider-level encryption at rest, not application-level encryption, in V1**; moderators read only a scoped excerpt attached to a report; no message text in logs, push, email or Sentry | Moderators need scoped access and members need in-conversation search | A database-level compromise exposes message text; reconsider after the pilot | security §8 |
| ADR-021 | **Verification: data model in M7, workflow and badge post-MVP**, the badge flag stays off | OD-03/04 are unanswered and must not be invented | **Deviation from brief Part 15** (verification workflow in Phase 6) — see §2 | implementation-roadmap §2 |
| ADR-022 | **OTP is bound to the number and purpose, not to a challenge id.** `POST /auth/otp/request {mobile, locale, purpose, captchaToken?}` → `200 {resendAfterSeconds}`; `POST /auth/otp/verify {mobile, purpose, code}` → `200 {outcome: LOGIN \| SIGNUP}`. Clients route by `outcome`, never by the purpose they asked for | Nothing for a client to store or leak between screens; a number that has no account cannot be told apart from one that has until the code is proved | Replaces the earlier `challengeId` / `next` design in api-contracts; the web keeps only the number (masked) in session storage for the verify screen | api-contracts §4.2, security §4 |
| ADR-023 | **Anti-enumeration by construction**: the request answer is identical for known and unknown numbers, a phantom challenge is stored for an unknown `LOGIN` number, and every answer is padded to a minimum response time (`OTP_MIN_RESPONSE_MS`) | Stops number-guessing and timing probes against a community-sized user base | A slower floor on every request; tests turn the floor off (`0`) | security §4 |
| ADR-024 | **Signup is three server-checked steps with a short-lived signup session**: verified code → `kmm_signup` cookie (30 min, hashed token) → eligibility (any "No" deletes the session and stores nothing) → `POST /auth/signup/complete` with an `Idempotency-Key`, which creates user, draft profile, consents, audit row and first session in one transaction. A replay returns the saved answer and sets **no** login cookie, so the client checks `GET /me/session` afterwards | No account can exist without OTP, both declarations and explicit Terms and Privacy acceptance; a lost reply can be retried safely | The age and community declarations are attached by the server; the consent texts are placeholders until counsel reviews them | api-contracts §4.2, security §4, database-model |
| ADR-025 | **Abuse limits live in Redis and are never flushed or raised to make tests pass.** Per number: 30 s cooldown across both purposes, 5 / hour, 10 / day, 5 verify attempts. Per IP per hour: `otp-request` 20, `otp-verify` 60, `signup-eligibility` 30, `signup-complete` 10. Per device cookie: 10 / hour. Counters last an hour | Cheap, fast, and the same limits run in development and production | Opt-in real-API tests share the 20 / hour budget and must use a fresh Redis database number | security §4, api-contracts §7 |
| ADR-026 | **Development-only controls cannot reach production**: the `console` SMS adapter, the no-op bot challenge and `DEMO_OTP_CODE` (a fixed code for the reserved numbers +91 99999 00000 to 00009 only) make the API **refuse to start** when `NODE_ENV=production` | A forgotten setting must fail loudly, not quietly open a hole | Launch needs a real SMS provider (OD-01, OD-29) and a real bot challenge | security §4, `.env.example` |
| ADR-027 | **The browser treats `GET /me/session` as the only truth about who is logged in.** No token is kept in `localStorage` or `sessionStorage`; the CSRF token is held in memory and refreshed once on `CSRF_FAILED`. The header and every member page ask the API, and a visitor is sent to `/login`; a login that ends elsewhere is noticed on the next page | Works on shared family phones and survives a logout in another tab | One extra request per page view; a visitor's 401 shows as a console line | architecture §6.2, web `session-api` |
---

## 2. Deviations from the brief

### 2.1 Where this plan differs from brief Part 15

| ADR | Brief | This plan | Reversible? |
|---|---|---|---|
| ADR-016 | Admin and safety (Phase 6) after discovery and messaging | Admin foundation **before** profile review (M5) | Yes, but review would then need an interim unprotected surface, which I advise against |
| ADR-014 | Payments (Phase 7) **before** the pilot (Phase 9, which includes payment and webhook reconciliation tests) | Payments **after** the pilot (M17); entitlements are real from M8 via a free plan | **Yes — M17 can be pulled forward** once OD-07–10 and OD-27 are answered; the payment tests move with it. This is my judgement from Part 16 and Part 17, not an instruction in the brief |
| ADR-021 | Verification workflow (Phase 6) | Data model in M7, workflow post-MVP | Yes, once OD-03/04 are answered |

### 2.2 Brief phase → milestone

| Brief phase | Milestones here |
|---|---|
| 0 Audit | M0 |
| 1 Foundation | M1 |
| 2 Auth and onboarding | M2 |
| 3 Profile system | M3 (reference data), M4 (wizard 1–7), M6 (photos, wizard 8–9, submit), M7 (review) |
| 4 Member discovery | M3 (locations), M8 |
| 5 Interests and messaging | M9, M10, M11 |
| 6 Admin and safety | M5 (pulled forward), M7 (review), M10 (moderation), M13 (privacy requests), M14 (support) |
| 7 Membership and payments | M17 (moved after pilot; stub in M8) |
| 8 Notifications and public content | M12, M14, M15 |
| 9 Hardening and pilot | M16 |
| 10 Capacitor | M18 (evaluation only) |

### 2.3 Design corrections applied by default

These change what the Stitch screens show. They follow the brief's rules, so I apply them unless you object. Full list and screens affected: `design-audit.md` §3.

| Audit ID | Correction |
|---|---|
| A-01 | First name + last initial before connection (confirm via **OD-19**) |
| A-02 | No "Verified" or "ID verified" wording or badge until a verification policy exists |
| A-03 | All consent checkboxes start unchecked |
| A-05 | Exact Profile ID lookup only — no name search (the brief is silent; the design added it) |
| A-06 | Logged-out visitors see clearly labelled sample cards, never real members |
| A-07, A-08 | No profile-visitor counts and no chat attachment button in V1 |
| A-12 | "Match" wording replaced (Discover profiles, Mutual connection) |
| A-15 | Checkout totals computed on the server (the design's ₹999 − ₹100 = ₹999 is wrong) |
| A-24 | `page-margin: 24px` token dropped (32 px desktop, 16 px mobile) |

### 2.4 Optional scope trims

The brief's Part 16 lists items that **may** follow the core MVP. My MVP (M1–M16) includes simple versions of some of them. If you want a smaller first release you can defer, without touching safety or privacy work:

| Item | In my MVP as | Cheaper alternative |
|---|---|---|
| CMS and blog authoring (M14) | Admin editor with draft/publish, sanitised blocks | Public pages, FAQs and legal text managed in code and reviewed through pull requests; CMS editor and blog after the pilot |
| Saved searches (M8) | Entitlement-gated feature | Defer with the paid plans |
| Read receipts and in-conversation search (M10) | Optional, configurable | Defer; core chat is unaffected |

---

## 3. Open decisions

**Needed first.** To start Milestone 1 I need **OD-33**. To finish Milestone 2 I need **OD-01**, **OD-02** and **OD-29**. Milestone 4 needs **OD-19**, **OD-20**, **OD-22**, **OD-34** and **OD-14**. **OD-23** is needed to deploy a staging site and again for production before M16. **OD-16** (legal) has the longest lead time and gates the pilot, not the building.

| ID | Question | Why it matters | Build default until answered | Needed by | Status |
|---|---|---|---|---|---|
| **OD-01** | Which OTP/SMS provider, sender ID, template approval and commercial plan? | OTP is the only login. Indian transactional SMS usually needs sender-ID and message-template registration, which takes time | `SmsProvider` adapter with a console provider only. Shortlist two or three providers with Indian template-registration support and delivery receipts (candidates to evaluate, not endorsements: MSG91, Twilio, AWS SNS — verify current terms and prices). Start onboarding in M1 | M2 (real SMS in staging) | Open |
| **OD-02** | Default language: English, Marathi or other? | Decides where `/` sends a first-time visitor and which copy gets native review first | Redirect by browser language, fall back to English; language switchable at any time; all three locales built | M2 | Open |
| **OD-03** | What qualifies someone as Koli Mahadev for verification? What evidence, if any? Who reviews? | A badge makes a claim to every member; the wrong policy collects sensitive documents or excludes genuine families | No badge, no evidence collection. Members declare community membership; reviewers check the profile for completeness and policy. Verification model exists, flag off | M7 (model only) | Open |
| **OD-04** | Is identity verification in V1, optional, or later? What does the badge mean? | Same as above, plus legal exposure | Later and optional; never Aadhaar or a community certificate by default | M7 | Open |
| **OD-05** | Which profile fields are moderated and what edits trigger re-review? | Controls whether a published profile can change what members see before a human looks | Re-review for name, date of birth, gender, photos, about-me / introduction and community fields; all other fields edit in place | M7 | Open |
| **OD-06** | Photo gate: who can see which photos? What is "eligible"? Is a photo required to publish? | Photo privacy is the highest-fear feature | Three visibility settings, default **Accepted connections**; "eligible" = signed-in member with a published profile; photo **not** required to publish | M6 | Open |
| **OD-07** | Plan prices, durations, taxes, feature limits (₹199/₹999 are design examples only) | No price may be hard-coded | One **Free** plan seeded; paid plans are created in the admin console later; free-plan limits (daily interests, saved searches) as settings | M8 (free limits), M17 (paid) | Open |
| **OD-08** | Any auto-renewing plans? If yes, consent wording and terms | Recurring billing needs explicit consent and legal terms; the design contradicts itself (audit A-16) | None. Fixed duration, manual renewal; feature flag off | M17 | Open |
| **OD-09** | Refund policy: eligibility, partial refunds, timelines, legal review | Refunds touch consumer law and tax records | Workflow supports full and partial refunds, completing only on gateway confirmation; policy text is a placeholder marked pending legal review | M17 | Open |
| **OD-10** | Payment gateway account, onboarding and webhook setup (Razorpay proposed) | Gateway onboarding needs the legal entity and business documents, which take time | Razorpay test mode behind the adapter | M17 | Open |
| **OD-11** | Email provider (AWS SES proposed): account, domain verification, sending setup | Needs a domain and DNS records (SPF, DKIM, DMARC) and production sending access, which have lead time | Mailpit locally; SES in staging once the domain exists | M12 | Open |
| **OD-12** | Object storage: AWS S3 or Cloudflare R2 | Cost, region, security and operations | S3-compatible adapter; MinIO locally. Decide together with OD-23 | M6 | Open |
| **OD-13** | Launch geography and initial seeding | Maharashtra-heavy designs vs India-wide ambition | Full Maharashtra hierarchy to taluka; other states to district level; search works India-wide | M3 | Open |
| **OD-14** | Is Kuldaivat a V1 field? | Mentioned once in the designs, not in the wizard | Not in V1; the community-value model can add it later without a rebuild | M4 | Open |
| **OD-15** | Public success stories: consent form and moderation workflow | Stories identify real people | No stories at launch; the page shows only a "share your story" invitation once the consent flow exists | M14 | Open |
| **OD-16** | Data retention and legal policies for the actual operating entity, jurisdiction and providers (including DPDP Act applicability) | Consent wording, retention periods, deletion rules, grievance contact and all legal pages depend on it | Placeholder values everywhere, legal pages marked *draft — pending legal review*; **no compliance claim is made anywhere**. Engage counsel early | M2 (consent text), M13, M14; **gates the pilot** | Open |
| **OD-17** | When to package with Capacitor | Native packaging only makes sense once the PWA is stable | After the pilot; M18 is an evaluation only | M18 | Open |
| **OD-18** | Analytics and tracking tools and consent requirements | Non-essential tracking needs consent and a lawful tool choice | No third-party analytics; first-party aggregate counters; cookie-consent banner ready with tracking off | M16 | Open |
| **OD-19** | Name shown before connection | Design shows full names; brief and design system say initials or first name | **First name + last initial**; owner may choose to show their full name to connections | M4 | Open |
| **OD-20** | Profile ID format | The design has four formats and sequential numbers leak growth and invite guessing | `KM-` + 8 random characters from an unambiguous alphabet (no I, L, O, U), case-insensitive on input, non-sequential | M4 | Open |
| **OD-21** | Interest re-send cool-down and reverse-pending handling | Prevents harassment loops and duplicate interests | Block while the other side's interest is pending (offer *Accept*); **30 days** after a decline, none after a withdrawal; values stored as settings | M9 | Open |
| **OD-22** | Parents' names and family data depth | Third-party personal data about people who never consented | Do not collect parents' names; keep family type, values, parents' occupations and sibling counts, all optional | M4 | Open |
| **OD-23** | Hosting, region and deploy platform | Cost, India data residency preference, WebSocket and cookie routing, backups | Staging on a managed platform from M1; production chosen (AWS Mumbai or a managed platform with an India region) **before M16**, because the restore drill and load tests must run on it. Need your budget and who will operate it | M1 (staging), before M16 | Open |
| **OD-24** | Dark mode | The design enables it but defines no dark tokens | Not in V1 | post-launch | Open |
| **OD-25** | Admin host and MFA method | Admin hardening | Separate admin subdomain, TOTP authenticator app, passkeys later, optional IP allow-list | M5 | Open |
| **OD-26** | Location data source, licence and seeding | A normalised, correct hierarchy is a core feature. The India Local Government Directory is a candidate source, **unverified for format and licence** | Import script reading an approved dataset with English, Marathi and Hindi names, admin-editable. Fall back to hand-seeded Maharashtra districts and talukas if no suitable licensed dataset is confirmed | M3 | Open |
| **OD-27** | Domain, brand, logo, app icons and legal entity (name, address, tax details, grievance contact) | Needed for the PWA icons, legal pages, invoices and emails. No logo or icon files exist in the ZIP | Configurable placeholders; clearly marked draft | M14, M15, M17 | Open |
| **OD-28** | Account-state model: how do **Hide**, **Pause** and **Delete** differ? Is there "Deactivate"? Can a paused member read existing chats? | The design shows five overlapping options (audit A-19) | Hide (visibility only) · Pause (account state: off discovery, no new interests or messages, existing chats readable) · Delete (request workflow). No "Deactivate" | M13 | Open |
| **OD-29** | SMS sender and template registration, country restriction, and what a login with an **unregistered** number does | Cost, fraud and clarity for genuine new users | +91 only; registered OTP template; login with an unregistered number sends **no SMS** and the screen explains ("If this number is registered, we have sent a code. New here? Create a profile"). Alternative: always send and continue into sign-up — friendlier, costs more SMS | M2 | Open |
| **OD-30** | Message retention | Privacy and safety evidence pull in opposite directions | Keep while the connection exists; on account deletion remove or replace with a "deleted member" placeholder; messages preserved in a report case follow the moderation retention period | M10 | Open |
| **OD-31** | Profile-visitor feature | Visitor lists raise privacy questions | Not built in V1; revisit after the pilot with an opt-in or aggregate-only design | post-pilot | Open |
| **OD-32** | Who curates community values (sub-community, Kul, Gotra, Devak) and approves member-proposed "Other" values | Wrong or fake values damage trust and matching | Super Admin or Content Manager curates; "Other" proposals go to a queue; initial list supplied and reviewed by community representatives | M3 | Open |
| **OD-33** | Where does the code live and how is it delivered each milestone? | I can attach a GitHub repository to this session, or deliver a zip per milestone | Private GitHub repository (preferred); otherwise a zip per milestone. Please give the repository name or confirm the zip route | **M1** | Open |
| **OD-34** | Gender options | The brief and designs show only Male and Female (bride/groom); the choice is hard to change later | Male / Female as in the brief; stored so another value can be added by migration | M4 | Open |

---

## 4. How to answer

Reply with the IDs and your choices, for example: "OD-33 GitHub, repo `…`; OD-02 Marathi; OD-19 as recommended; OD-23 defer". "As recommended" accepts the build default. Anything you defer keeps its default and is raised again in the milestone report that needs it.

For ADRs: reply with the number of any you want changed; silence means accepted at the start of M1.
