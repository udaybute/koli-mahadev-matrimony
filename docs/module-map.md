# Module Map — NestJS Modular Monolith

The 31 modules from brief Part 7, with ownership, public API, dependencies, events and the build phase. Table names are Prisma model names (see `database-model.md`). Anatomy of a module, and how boundaries are enforced, is in `architecture.md` §6.

## 1. Layering rule (prevents circular dependencies)

A module may call the **public facade** of modules in the **same or a lower layer**. Upward communication is by **domain events** only.

| Layer | Modules (lowest first — see the in-layer rule below) |
|---|---|
| L0 Foundation | `system`, `audit`, `rbac` |
| L1 Identity & consent | `users`, `privacy`, `auth`, `admin` |
| L2 Reference data | `locations`, `community` |
| L2.5 Entitlements | `subscriptions` *(plans and entitlement checks only; no payment logic)* |
| L3 Profile | `family`, `preferences`, `media`, `profiles` |
| L3.5 Safety primitives | `moderation` *(blocks, reports, restrictions)* |
| L4 Relationships | `conversations`, `shortlists`, `discovery`, `interests`, `messaging`, `contact-sharing` |
| L5 Commerce | `coupons`, `payments`, `refunds` |
| L6 Communication | `email`, `notifications` |
| L7 Operations & content | `profile-review`, `verification`, `support`, `content`, `analytics` |
| L8 Composition *(not a module)* | `apps/api/src/policies/`: `ProfileAccessPolicy`, `ProfileProjection`, `PhotoAccessPolicy`, `ConversationPolicy` |

Rules that keep the layers honest:
- **In-layer order.** Inside a layer a module may call only the modules listed before it (to its left). `profiles` calls `family`, `preferences` and `media`; they never call `profiles` — they receive a `profileId` resolved through `users` (which owns the user → profile link).
- **Cross-module authorization lives in L8.** Questions like "may this viewer see this photo / profile / conversation?" need blocks (L3.5), connections (L4), privacy settings (L3) and publication state at once. They are answered by the policies in `apps/api/src/policies/`, which may call any module facade. Domain modules store data and enforce their own invariants but do not decide cross-module visibility. `ProfileProjection` is the only code that turns a profile into a DTO; it is reviewed with the `profiles` module but lives in L8, and it enriches cards with `isShortlisted` and the interest state by calling `shortlists` and `interests`.
- **Ports live in `apps/api/src/common/ports/`.** Where a lower module needs something a higher module provides, it defines an interface there and the higher module registers an implementation at boot. Neither imports the other.
  - `moderation` needs message and profile excerpts for reports → `ReportableContentProvider`, implemented by `messaging` and `profiles`.
  - `privacy` needs every module's export and erasure → `DataSubjectParticipant` registry; each module that owns member data registers `exportFor(user)` and `eraseFor(user)`.
- **Block checks.** `discovery`, `interests`, `conversations`, `messaging`, `contact-sharing` and the L8 policies all call `moderation.blocks.isBlockedEitherWay(a, b)` (a cheap, indexed read), which is why `moderation` sits below them.
- **Upward communication is by domain events only.**

`profile-review` and `verification` sit above `profiles` and change its state **only** through `profiles` facade methods (`applyReviewDecision`, `setVerificationSummary`).

## 2. Module catalogue

Events listed are the principal ones emitted (✉) from the brief's §9.4 plus those the design requires. Every event is written to the outbox in the same transaction as the state change.

| # | Module | Responsibility | Owns (tables) | Public facade (examples) | Depends on | Emits ✉ | Phase |
|---|---|---|---|---|---|---|---|
| 1 | `auth` | OTP challenges, signup session, login, sessions, mobile change, realtime tickets | OtpChallenge, SignupSession, UserSession, LoginEvent | `requestOtp`, `verifyOtp`, `createSession`, `revokeSessions`, `requireFreshOtp`, `issueRealtimeTicket` | users, privacy, system, audit | USER_REGISTERED, SECURITY_LOGIN_ALERT | M2 |
| 2 | `users` | Account identity, account state, locale, profile ownership link | User, AccountStatusHistory | `getById`, `findByMobileHash`, `setStatus`, `pause/resume`, `markDeletionPending` | system, audit | ACCOUNT_STATUS_CHANGED | M2 |
| 3 | `profiles` | Profile lifecycle, personal details, education/career/lifestyle, completeness, publication state, owner/preview projection | Profile, ProfileStatusHistory, ProfileChangeRequest, ProfileEducation, ProfileCareer, ProfileLifestyle | `getDraft`, `saveStep`, `submit`, `applyReviewDecision`, `readForProjection(profileId)`, `computeCompleteness` | users, locations, community, family, preferences, media, system | PROFILE_SUBMITTED, PROFILE_PUBLISHED, PROFILE_UPDATED | M4 |
| 4 | `family` | Family background fields | ProfileFamily | `get`, `save` | users (owner link), locations | — (via profiles) | M4 |
| 5 | `community` | Koli Mahadev identity, controlled community values, moderated "Other" | CommunityValue, ProfileCommunity | `listValues`, `saveProfileCommunity`, `submitOther` | locations, system | COMMUNITY_VALUE_PROPOSED | M3 / M4 |
| 6 | `locations` | Country→State→District→Taluka→Village hierarchy, i18n names, admin CRUD, import | Location | `search`, `children`, `ancestors`, `import`, `upsert` | system, audit | LOCATION_CHANGED (rebuild projection) | M3 |
| 7 | `preferences` | Partner preferences, per-profile privacy settings (photo visibility, name/income/village sharing, discovery visibility) | PartnerPreference, PartnerPreferenceLocation, ProfilePrivacySetting | `getPreference`, `savePreference`, `getPrivacy`, `savePrivacy` | profiles-owner link via users, locations, audit | PRIVACY_SETTINGS_CHANGED | M4 |
| 8 | `discovery` | Search, filters, sort, recommendations, saved searches, search projection | ProfileSearchIndex, SavedSearch, (ProfileView — deferred) | `search`, `getSaved`, `projectProfile(id)` (consumer) | profiles, preferences, locations, moderation, subscriptions (entitlements) | — | M8 |
| 9 | `interests` | Interest state machine, history, duplicate prevention, acceptance workflow | Interest, InterestEvent | `send`, `accept`, `decline`, `withdraw`, `listReceived/Sent`, `markSeen` | profiles, moderation, conversations, subscriptions | INTEREST_RECEIVED/ACCEPTED/DECLINED/WITHDRAWN | M9 |
| 10 | `shortlists` | Saved profiles | Shortlist | `add`, `remove`, `list` | profiles, moderation | — | M8 |
| 11 | `conversations` | Connection and conversation creation/authorization, membership, read pointers | Connection, Conversation, ConversationMember | `openFor(interest)`, `authorize(user, conv)`, `list`, `markRead`, `closeForBlock` | profiles, moderation | CONNECTION_CREATED | M9 / M10 |
| 12 | `messaging` | Message persistence, delivery/read state, Socket.IO gateway | Message | `send`, `history`, `search`, gateway events | conversations, moderation, auth (tickets) | MESSAGE_CREATED | M10 |
| 13 | `media` | Upload slots, processing, derivatives, photo access policy, locked-photo thumbnails, photo-access requests | ProfilePhoto, MediaUpload, PhotoAccessRequest, PhotoAccessGrant | `createUpload`, `complete`, `signedUrl(photoId, variant, decision)`, `createAccessRequest`, `decideAccess`, `grantsFor` | users (owner link), system (storage) | PHOTO_ACCESS_REQUESTED/DECIDED | M6 / M11 |
| 14 | `verification` | Cases, evidence metadata, decisions, evidence access log | VerificationCase, VerificationEvidence, VerificationDecision, EvidenceAccessLog | `submit`, `decide`, `getEvidenceUrl` (audited) | profiles, media (storage), rbac, audit | VERIFICATION_UPDATED | model M7, flow post-MVP |
| 15 | `profile-review` | Review queue, checklist, change requests, publish gate | ProfileReview, ReviewEvent | `queue`, `claim`, `decide`, `requestChanges` | profiles, rbac, audit | PROFILE_APPROVED, PROFILE_CHANGES_REQUESTED, PROFILE_REJECTED | M7 |
| 16 | `moderation` | Blocks, reports, cases, actions, restrictions, admin notes | UserBlock, Report, ModerationCase, ModerationAction, AccountRestriction, AdminNote | `block`, `unblock`, `isBlockedEitherWay`, `report`, `act`, `activeRestrictions` | users, rbac, audit, ports from messaging/profiles | USER_BLOCKED, REPORT_CREATED, ACCOUNT_RESTRICTED | M10 |
| 17 | `contact-sharing` | Contact requests, per-field grants, revocation, history | ContactShareRequest, ContactShareGrant, ContactShareEvent | `request`, `decide`, `revoke`, `readGranted(viewer, target)` | conversations, users, moderation, system(encryption) | CONTACT_SHARE_REQUESTED/APPROVED/DECLINED/REVOKED | M11 |
| 18 | `subscriptions` | Plans (versioned), features, member subscriptions, entitlement checks | SubscriptionPlan, SubscriptionPlanVersion, PlanFeature, Subscription | `getEntitlements(user)`, `activate(order)`, `cancel`, `expireDue` | users, system | SUBSCRIPTION_ACTIVATED, SUBSCRIPTION_EXPIRING, SUBSCRIPTION_CANCELLED | free-plan stub M8, full M17 |
| 19 | `payments` | Orders, transactions, webhooks, reconciliation, receipts/invoices | PaymentOrder, PaymentTransaction, PaymentWebhookEvent, Invoice | `createOrder`, `confirm`, `handleWebhook`, `reconcile` | subscriptions, coupons, users, system (gateway adapter) | PAYMENT_CONFIRMED, PAYMENT_FAILED | M17 |
| 20 | `refunds` | Refund cases and gateway status | Refund, RefundEvent | `request`, `review`, `process`, `onGatewayUpdate` | payments, subscriptions, rbac | REFUND_UPDATED | M17 |
| 21 | `coupons` | Promotion codes, eligibility, redemption | Coupon, CouponRedemption | `validate`, `redeem` (inside order TX) | users | — | M17 |
| 22 | `notifications` | In-app records, preferences, quiet hours, delivery tracking, push subscriptions, activity feed | Notification, NotificationPreference, NotificationDelivery, PushSubscription, ActivityEvent | `list`, `markRead`, `preferences`, `dispatch(event)` (consumer) | users, email, system | — | in-app M7, rest M12 |
| 23 | `email` | Template rendering (per locale/channel) and provider delivery (SES/SMS/Push adapters) | NotificationTemplate | `render`, `send` | system | — | M12 |
| 24 | `privacy` | Consent versions/records, data export/correction/deletion workflow, retention holds | ConsentVersion, ConsentRecord, DataRequest, DataExportArtifact, RetentionHold | `recordConsent`, `openRequest`, `advance`, `runExport`, `runDeletion` | users, audit, system; iterates the **`DataSubjectParticipant` registry** (port) — every module that owns member data registers `exportFor(user)` / `eraseFor(user)` at boot, so `privacy` imports none of them | DATA_REQUEST_UPDATED | consent M2, rights M13 |
| 25 | `support` | Tickets and replies, guest contact form | SupportTicket, SupportMessage, ContactFormSubmission | `open`, `reply`, `assign`, `close` | users, rbac | SUPPORT_REPLIED | M14 |
| 26 | `content` | Public CMS: pages, FAQs, blog, help, legal versions, success stories + consent | ContentPage, FaqCategory, Faq, BlogPost, HelpArticle, LegalDocumentVersion, SuccessStory, SuccessStoryConsent | `getPage`, `listFaqs`, `publish`, `recordStoryConsent` | system, rbac, audit | CONTENT_PUBLISHED | M14 |
| 27 | `admin` | Admin accounts, admin sessions, MFA enrolment, admin-only orchestration endpoints | AdminUser, AdminSession, AdminLoginEvent | `login`, `enrollMfa`, `invite`, `deactivate` | rbac, audit, system | ADMIN_ACCOUNT_CHANGED | M5 |
| 28 | `rbac` | Roles, permissions, guards, policy checks | Role, Permission, RolePermission, AdminUserRole | `can(admin, permission)`, `assignRole` | audit, system | ROLE_CHANGED | M5 |
| 29 | `analytics` | Aggregated, small-cell-suppressed metrics | AnalyticsDailyAggregate | `overview`, `funnel`, `exportAggregate` | read-only views of other modules via events | — | M16 / post-MVP |
| 30 | `audit` | Append-only audit log, evidence-access log writer, hash chain | AuditLog | `record(entry)`, `query(filter)` | — | — | writer M1, viewer M5 |
| 31 | `system` | Health, feature flags, settings, lookup values, outbox, idempotency, encryption/key service | FeatureFlag, SystemSetting, LookupValue, OutboxEvent, IdempotencyKey | `isEnabled`, `getSetting`, `lookup(category)`, `publishEvent`, `withIdempotency`, `encrypt/decrypt/blindIndex` | — | — | M1 |

`ProfileProjection` (L8, `apps/api/src/policies`) is the single place that builds profile DTOs; it gets raw data from `profiles.readForProjection`. No other module reads profile tables directly.

## 3. Cross-module workflows (orchestrated in one application service)

| Workflow | Orchestrator | Steps (all state changes in one DB transaction unless noted) |
|---|---|---|
| Register | `auth` | verify OTP → signup session → eligibility consents (`privacy.recordConsent`) → create `User` (`users`) → create empty `Profile` draft (`profiles`) → session → outbox `USER_REGISTERED` |
| Submit & publish | `profile-review` | `profiles.submit` (validates completeness + age) → create `ProfileReview` → moderator `decide` → `profiles.applyReviewDecision` → outbox `PROFILE_APPROVED` → *(async)* search-projection + notification |
| Send interest | `interests` | check both profiles discoverable, no block, no active interest either direction, cool-down, rate limit, entitlement if gated → insert `Interest` + event → outbox `INTEREST_RECEIVED` |
| Accept interest | `interests` | see `architecture.md` §6.8 — lock interest → re-check → `ACCEPTED` → `conversations.openFor` → outbox |
| Send message | `messaging` | `conversations.authorize` + block re-check → insert idempotent `Message` → ack → emit to room → outbox `MESSAGE_CREATED` |
| Contact share | `contact-sharing` | request (rate-limited) → recipient picks fields → `ContactShareGrant` rows + event rows → outbox |
| Photo access | `PhotoAccessPolicy` (L8) | request (policy checks block, connection, setting) → owner decides → `media` creates `PhotoAccessGrant`; every image delivery runs `PhotoAccessPolicy.decide` and only then `media.signedUrl` |
| Block | `moderation` | insert `UserBlock` → `conversations.closeForBlock` → withdraw pending interests (via event) → projection refresh |
| Report & restrict | `moderation` | `Report` → case → snapshot excerpt via port → action → `AccountRestriction` → `users.setStatus` / sessions revoked (`auth`) |
| Purchase | `payments` | price from plan version + coupon → order → webhook → TX: order PAID, transaction CAPTURED, `subscriptions.activate`, coupon redeemed → outbox |
| Refund | `refunds` | request → review (finance) → gateway refund → webhook confirm → `COMPLETED` → entitlement adjust per policy → outbox |
| Pause / hide | `users` / `preferences` | status or visibility change → outbox → projection removes/restores profile |
| Delete account | `privacy` | OTP → `DELETION_PENDING` (sessions revoked, hidden) → admin retention check → `eraseFor(user)` hook in every owning module → tombstone user |
| Export data | `privacy` | OTP → job calls `exportFor(user)` in each module → zip → single-use link |

## 4. Frontend feature folders ↔ backend modules

| `apps/web/src/features/…` | Backend modules |
|---|---|
| `auth` | auth, users, privacy (consent) |
| `onboarding` (wizard) | profiles, family, community, locations, preferences, media |
| `profile` (own profile, preview, edit) | profiles, family, community, preferences |
| `discovery` | discovery, locations, subscriptions (entitlement hints) |
| `profile-view` | profiles, interests, shortlists, moderation, media |
| `interests` | interests, conversations |
| `messaging` | conversations, messaging, contact-sharing, moderation |
| `photos` | media |
| `notifications` | notifications |
| `membership` | subscriptions, payments, refunds, coupons |
| `settings` | users, preferences, privacy, auth (sessions), contact-sharing, moderation (blocks) |
| `public` (marketing/CMS) | content, support |
| `pwa` | — (client only) |
| `admin/*` | admin, rbac, audit, profile-review, verification, moderation, subscriptions, payments, refunds, content, support, privacy, locations, community, analytics, system |

## 5. Enforcement

- `dependency-cruiser` config encodes the layer table **and the in-layer order**; CI fails on any import that points upward, sideways into another module's internals, or from `packages/*` into `apps/*`.
- ESLint rule: Prisma client may be imported only from `modules/*/data/**` and `infra/prisma`.
- Architecture test (Vitest) asserts every module exports `index.ts` and no other path is imported across modules.
- Event contracts live in `packages/types` (`events.ts`) with Zod schemas so producers and consumers cannot drift.
