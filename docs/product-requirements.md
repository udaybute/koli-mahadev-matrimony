# Product Requirements — Koli Mahadev Matrimony

Engineering-readable restatement of `MASTER_BRIEF.md` (Parts 2–4, 10, 16, 18) with stable IDs, plus the corrections from the design audit. Where this document and the brief disagree, **the brief wins** and the difference is listed in `decision-log.md`.

Phase tags: **MVP** = must-have for first production release (brief Part 16) · **P2** = after core MVP.

---

## 1. Product summary

A community-specific matrimonial platform for **adult (18+) Koli Mahadev members and their families** in Maharashtra and across India. Privacy-first and consent-driven; matrimonial and family-aware (not swipe-based dating). Responsive web + installable PWA first (Capacitor later); English, Marathi, Hindi.

Out of scope for V1: multi-profile family accounts · chat attachments / voice / video · profile-visitor analytics · native Capacitor apps · Aadhaar or community-certificate collection · compatibility percentages · dark mode.

## 2. Roles

| Role | Type | Scope |
|---|---|---|
| Member / profile owner | Member account | Own profile, discovery, interests, chat, settings |
| Family-assisted creator | Member account | Same as member; `createdFor` records who helps. **One account = one profile.** Helper contact details are never exposed |
| Super Admin | Admin | Everything incl. roles, exports, deletion processing |
| Operations Admin | Admin | Members, support, operations within assigned permissions |
| Profile Moderator | Admin | Review queue, publication decisions |
| Verification Officer | Admin | Verification cases and evidence (restricted, access-logged) |
| Safety Moderator | Admin | Reports, restrictions, suspensions, scoped conversation context |
| Finance Manager | Admin | Plans, transactions, refunds, financial reports — **no message access** |
| Customer Support | Admin | Tickets with masked member data |
| Content Manager | Admin | Public pages, FAQs, help, consented stories — **no payment access** |
| Analytics Viewer | Admin | Aggregated, small-cell-suppressed metrics only |

Admin accounts are **separate** from member accounts (ADR-004). Permissions are checked server-side per action (module × view/create/edit/approve/export/delete).

## 3. Separate lifecycles (never conflate)

| Concept | Values | Controlled by |
|---|---|---|
| **Profile completeness** | 0–100 computed server-side from filled fields | system |
| **Profile publication status** | `DRAFT → SUBMITTED → PENDING_REVIEW → (CHANGES_REQUESTED ↔ resubmit) → PUBLISHED`; terminal/side states `REJECTED`, `SUSPENDED` | member submits; moderators decide |
| **Profile visibility** | `VISIBLE` · `HIDDEN` (hidden from discovery only; existing connections keep chatting) | member |
| **Account status** | `ACTIVE` · `PAUSED` (member; removed from discovery, new interests/messages disabled, only essential notices) · `SUSPENDED` / `RESTRICTED` (admin) · `DELETION_PENDING` · `DELETED` | member / admin |
| **Verification status** | `NOT_SUBMITTED, SUBMITTED, PENDING_REVIEW, UNDER_REVIEW, VERIFIED, REJECTED, ADDITIONAL_INFORMATION_REQUIRED` (badge hidden behind a flag until policy exists) | verification officers |
| **Interest** | `PENDING → ACCEPTED \| DECLINED \| WITHDRAWN` (terminal states never reopen; "New" = `seenAt` flag, not a status) | sender/receiver |
| **Connection** | `ACTIVE → BLOCKED \| CLOSED` | system |
| **Contact-share request** | `PENDING → APPROVED \| DECLINED \| CANCELLED \| EXPIRED`; per-field grant `ACTIVE → REVOKED` | recipient |
| **Photo-access request** | `PENDING → APPROVED \| DECLINED`, grant `REVOKED` | photo owner |
| **Payment order** | `CREATED → PENDING → PAID \| FAILED \| EXPIRED` | gateway-verified |
| **Subscription** | `PENDING → ACTIVE → CANCELLED (active until end) → EXPIRED` | derived from verified payment |
| **Refund** | `REQUESTED → UNDER_REVIEW → PROCESSING → COMPLETED \| REJECTED \| FAILED` (COMPLETED only on gateway confirmation) | finance + gateway |
| **Report / moderation case** | `NEW → INVESTIGATING → ESCALATED → RESOLVED \| DISMISSED` | safety moderators |
| **Data request** | `RECEIVED → IDENTITY_VERIFIED → IN_REVIEW → PROCESSING → COMPLETED \| REJECTED \| CANCELLED` | privacy admins |

Derived rule — a profile is **discoverable** only if: `publicationStatus = PUBLISHED` ∧ `visibility = VISIBLE` ∧ owner account `ACTIVE` ∧ no active restriction ∧ no block in either direction between viewer and owner. Hide ≠ pause ≠ delete; delete ≠ subscription cancellation; contact-share revocation ≠ deletion of copied data; completeness ≠ approval ≠ verification.

## 4. Functional requirements

### 4.1 Authentication & onboarding (MVP)
| ID | Requirement |
|---|---|
| FR-AUTH-01 | Passwordless login with mobile number + 6-digit OTP; default country code +91 |
| FR-AUTH-02 | OTP UI: paste support, 30 s resend timer, change number, clear errors (invalid, expired, too many requests, network) |
| FR-AUTH-03 | OTP: expiry, resend cooldown, attempt limit, rate limits (mobile, IP, device), single use; stored hashed; never logged |
| FR-AUTH-04 | After OTP, **new** numbers continue to eligibility, **existing** numbers log in; responses must not reveal whether a number is registered before OTP success |
| FR-AUTH-05 | Eligibility step: confirm adult community member + 18+ declaration; "No" ends the flow and creates no account and stores nothing beyond a rate-limit counter |
| FR-AUTH-06 | Sessions: revocable, listed in settings with approximate location, "log out all other devices" |
| FR-AUTH-07 | Mobile-number change requires OTP on the new number; old number is notified |
| FR-AUTH-08 | SMS provider behind an adapter (provider TBD — OD-01) |

### 4.2 Profile (MVP)
| ID | Requirement |
|---|---|
| FR-PRF-01 | Nine-step wizard: Personal, Community, Family, Location, Education & Career, Lifestyle, Partner Preferences, Photos & Privacy, Preview & Submit |
| FR-PRF-02 | Drafts with **real** autosave (the UI says "Your progress is saved" — it must be true), resume later, edit completed steps, Save & Exit |
| FR-PRF-03 | `createdFor` ∈ Myself, Son, Daughter, Brother, Sister, Other family member |
| FR-PRF-04 | Optional means optional: Kul, Gotra, Devak, sub-community, income, parent details, family details, photo; offer "Prefer not to say" / "Not applicable" |
| FR-PRF-05 | Controlled vocabularies (admin-managed) with a moderated "Other"; locations from the normalized hierarchy (Country→State→District→Taluka→City/Village) |
| FR-PRF-06 | No GPS or street address collected; community fields are never inferred from surname/village/family |
| FR-PRF-07 | Age ≥ 18 enforced in UI, service and DB; DOB stored, only age displayed |
| FR-PRF-08 | Preview shows the pre-connection (public-to-members) view with edit links; declarations start **unchecked** |
| FR-PRF-09 | Submission → review queue; member sees status, requested changes and can resubmit |
| FR-PRF-10 | Edits after publication follow the re-review policy (moderated fields TBD — OD-05) |

### 4.3 Review, verification (MVP review; verification model MVP, badge later)
| ID | Requirement |
|---|---|
| FR-REV-01 | Moderator queue with checklist, internal notes, request-changes / approve / reject; each decision audited; approval = publication only |
| FR-VER-01 | Separate verification cases, evidence (private, view-logged, download disabled) and decisions; no default Aadhaar / community certificate |
| FR-VER-02 | Verification badge is **feature-flagged off** until method, evidence, review policy and lifecycle are approved (OD-03/04) |

### 4.4 Discovery (MVP)
| ID | Requirement |
|---|---|
| FR-DSC-01 | Basic filters: looking for (bride/groom), age range, height range, marital status, location |
| FR-DSC-02 | Advanced filters: full location hierarchy, education, profession, optional income range, family type/values, optional community fields, lifestyle, recently joined, completed, photo available / visible to me. "Verified only" appears only after real verification exists |
| FR-DSC-03 | Server-side filtering, sorting (recommended, recently joined, recently updated, age asc/desc) and cursor pagination; grid/list; filter chips + clear-all; filters preserved on return from a profile |
| FR-DSC-04 | Exclude unpublished, suspended, hidden, paused, blocked and ineligible profiles; never return under-18 profiles |
| FR-DSC-05 | Search by Profile ID (exact match) only; **no name search** (audit A-05) |
| FR-DSC-06 | Saved searches (create, rename, apply, delete) — Premium-gated per OD-07 |
| FR-DSC-07 | "Recommended" is explained only by preference alignment; no compatibility percentage |
| FR-SHL-01 | Shortlist: add/remove, list, paginate, no duplicates, respects blocks/visibility/unavailable states |

### 4.5 Detailed profile (MVP)
| ID | Requirement |
|---|---|
| FR-PRO-01 | Show only fields the owner shares **and** the viewer is authorised to see (matrix in `security-privacy.md` §3) |
| FR-PRO-02 | Pre-connection: first name + last initial, Profile ID, age, height, marital status, education, profession, current city/district, ancestral taluka/district (OD-19) |
| FR-PRO-03 | Actions: view photos (if permitted), send interest, shortlist, report, block |
| FR-PRO-04 | Blocked/hidden/unavailable profiles return a generic "unavailable" state that does not reveal why |

### 4.6 Interests & connections (MVP)
| ID | Requirement |
|---|---|
| FR-INT-01 | Send interest with optional introductory message (moderated); received / sent / mutual lists with filter and sort |
| FR-INT-02 | Accept / decline (receiver), withdraw while pending (sender); enforced on the backend; full state history stored |
| FR-INT-03 | Accepting creates the connection and conversation in one transaction; does **not** share phone/email |
| FR-INT-04 | Notifications for meaningful state changes (received, accepted); declines are shown to the sender neutrally |

### 4.7 Messaging, contact sharing, photo access (MVP)
| ID | Requirement |
|---|---|
| FR-MSG-01 | Text-only private chat, only inside an active connection; realtime delivery + persisted history; unread counts; search; message states sending/sent/failed/retry; read receipts optional and configurable |
| FR-MSG-02 | Server authorises every conversation/message request incl. block state; rate limits; no message bodies in logs, lock-screen pushes or email previews |
| FR-MSG-03 | Offline: unsent text shown as "Draft — Not Sent"; never displayed as sent without server confirmation |
| FR-CON-01 | Contact sharing is its own consent flow: request → recipient chooses **mobile and/or email individually** (nothing pre-selected) → only approved fields are shared |
| FR-CON-02 | Declining does not end the connection; every grant/revoke is recorded with who/what/to whom/when; revoking stops future platform sharing only |
| FR-PHO-01 | Photo visibility: all eligible members · accepted connections · hidden until approved (per-request approval); checked on **every** image request; locked photos are server-generated blurred thumbnails |
| FR-SAF-01 | Report (profile or chat) → moderation case; chat reports open a restricted case with scoped excerpt; block is bidirectional in effect |

### 4.8 Membership & payments (P2 beyond core MVP, unless the owner pulls it forward)
| ID | Requirement |
|---|---|
| FR-BIL-01 | Admin-configurable plans, prices, durations and entitlements (no hard-coded prices — design values ₹199 / ₹999 are illustrative) |
| FR-BIL-02 | Checkout: server-computed price, discount, tax, total shown before payment; coupon handling; processing / success / failure / **pending** states; receipts and (separately) tax invoices |
| FR-BIL-03 | Razorpay behind a provider abstraction: server-created orders, signature verification, signed webhooks, idempotent processing, reconciliation of pending payments |
| FR-BIL-04 | Entitlements activate only after verified payment; payment status ≠ subscription status |
| FR-BIL-05 | Auto-renewal only with explicit, unchecked-by-default consent and clear terms (OD-08); V1 default is manual renewal |
| FR-BIL-06 | Cancellation keeps paid benefits until period end; refunds go through a queue and complete only on gateway confirmation |
| FR-BIL-07 | Contact sharing, safety and privacy features stay free and independent of membership |

### 4.9 Notifications & activity (MVP core; email/push progressive)
| ID | Requirement |
|---|---|
| FR-NOT-01 | In-app centre with read/unread, mark-all-read, filters, archive, deep links to authorised destinations |
| FR-NOT-02 | Categories: interests/connections, messages, profile/review, verification, membership/payments, security, announcements |
| FR-NOT-03 | Channels: in-app, Web Push, email, SMS (only where appropriate); per-category preferences, quiet hours for non-essential items; delivery status tracked separately from the notification record |
| FR-NOT-04 | Activity feed = the member's own chronological history; no other member's private activity |
| FR-NOT-05 | Templates in English, Marathi, Hindi; 17 transactional email templates in the design library (more are needed — see audit) |

### 4.10 Settings, privacy, data rights (MVP)
| ID | Requirement |
|---|---|
| FR-SET-01 | Personal info, edit profile, visibility, photo privacy, contact-sharing history/revoke, blocked members, language/region, notifications, security/sessions/login activity, subscription, consent history |
| FR-SET-02 | Data export, correction request, pause, delete-account request (OTP + review, controlled workflow, status shown) |
| FR-SET-03 | Deletion never hard-deletes financial, safety or legally required records without a retention decision (OD-16) |

### 4.11 Public site & content (MVP)
| ID | Requirement |
|---|---|
| FR-PUB-01 | Public pages listed in brief §4.1 incl. 404 / 500 / maintenance / unauthorized / restricted / offline, in EN/MR/HI |
| FR-PUB-02 | Unique title/description, canonical, hreflang, OG, sitemap, robots, accurate JSON-LD only; no private data indexed; no mass district pages |
| FR-PUB-03 | Cookie consent with essential / functional / analytics / marketing; non-essential tracking off until consent |
| FR-PUB-04 | Success stories only with documented participant consent; Sage Valmiki section as broader heritage only |
| FR-PUB-05 | Support/contact form with abuse protection; ticket categories per brief §4.18 |

### 4.12 Admin console (MVP: RBAC, audit, review, moderation, members; others progressive)
Overview & analytics (small-cell suppression) · member management (masked mobile, notes, suspend) · profile approvals · verification · safety & moderation · plans/payments/refunds · notifications & announcements · locations & community values · content & support · roles & RBAC · audit logs (append-only) · settings/system health · privacy requests.

### 4.13 PWA (MVP foundation)
Manifest, service worker, installable shell, contextual push permission (never at registration), safe offline shell. Cache **only** public static resources and public pages — never private profiles, photos, messages, OTPs, payment data, contact details or verification documents. No payments while offline.

## 5. Non-functional requirements

| Area | Requirement |
|---|---|
| Security/privacy | Brief Part 10 in full; see `security-privacy.md` |
| Performance | Server-side pagination everywhere; responsive images with reserved dimensions; usable on low-bandwidth Android; target LCP ≤ 2.5 s on 4G mobile for public pages (to be measured) |
| Accessibility | WCAG 2.2 AA target; keyboard, focus, labels, 44 px targets, reduced motion |
| i18n | EN/MR/HI, centralized dictionaries, locale-aware dates/numbers/currency, +40 % expansion tolerance |
| Reliability | Idempotent mutations and jobs, retries with back-off, dead-letter queue, health checks, backups with a tested restore |
| Observability | Structured logs with request IDs, Sentry, queue and webhook monitoring; no PII/OTP/token/message bodies in logs |
| Quality gates | CI: lint, typecheck, unit/integration tests, build; e2e for critical journeys; visual QA at 1440/1280/768/430/390/360 |
| Compliance | No legal-compliance claims until reviewed (DPDP Act applicability, retention, tax invoicing, SMS regulation) — OD-16 |

## 6. Definition of done (brief Part 18)

A module is done only when: UI matches the Stitch reference at all supported breakpoints (with the audit corrections) · API contract documented · server-side validation and authorization · DB constraints and indexes · loading/empty/error/success/permission-denied states · privacy rules respected · unit + integration tests for critical rules · localized · keyboard and touch accessible · logs/monitoring appropriate to risk · documented in `docs/` · **no demo data in production code**. Financial, verification, moderation, privacy and deletion workflows additionally need audit history and safe handling of retries and concurrent actions.
