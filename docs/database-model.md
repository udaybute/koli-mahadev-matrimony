# Database Model — ERD and Prisma Model Plan

PostgreSQL + Prisma, versioned migrations. This is the **model plan**: entities, relationships, constraints, indexes and the rules that must live in the database. The complete `schema.prisma` is written in Milestones 2–4 domain by domain (so each piece can be validated with `prisma validate`, migrated and tested) rather than guessed in one pass here.

The SQL in §5 was **executed against a throw-away PostgreSQL 16.15** during this audit; each constraint was tested with a passing and a failing insert (results in §5).

## 1. Conventions

| Topic | Rule |
|---|---|
| Identifiers | `uuid` primary keys, time-ordered (UUIDv7) so inserts stay index-friendly; verify Prisma `@default(uuid(7))` in the pinned Prisma version, otherwise generate in the application. Members never see these — they see a **non-sequential profile code** (`KM-…`, ADR-010) |
| Naming | Prisma models `PascalCase`; tables/columns `snake_case` through `@@map` / `@map` |
| Time | All timestamps `@db.Timestamptz(3)`; `createdAt`, `updatedAt` on every mutable table; dates of birth stored as `date` (compared in `Asia/Kolkata`) |
| Money | Integer **minor units** (paise) + `currency char(3)`; never floats |
| Enums | Prisma enums only for small, stable state sets (statuses, tiers). Anything an admin can edit (education levels, occupations, hobbies, community values, locations) is data, not an enum |
| JSON | `jsonb` only for payloads that are never filtered on (saved-search criteria, checklist results, notification params, scrubbed webhook payloads, audit before/after) |
| Deletion | No generic soft-delete. Erasure goes through per-module `eraseFor(user)` hooks; the `User` row becomes a **tombstone**. `deletedAt` exists only where restore is a feature (CMS) |
| Sensitive fields | `*_enc bytea` (AES-256-GCM, key-id prefixed) plus `*_hash bytea` blind index (HMAC-SHA-256, separate key) — never plaintext (ADR-013) |
| Audit | State machines keep history rows (`*Event` / `*StatusHistory`); admin and sensitive actions also write `AuditLog` |
| Prisma limits | Partial/expression indexes, CHECKs, triggers and extensions are **raw SQL in migrations** (`apps/api/prisma/sql/`), and a test asserts they exist (query `pg_indexes`/`pg_constraint`) so drift is caught |

## 2. Entity-relationship diagrams

Six diagrams by domain; entities are shown by Prisma model name. Cardinality uses crow's-foot notation.

### 2.1 Identity, consent, admin access

```mermaid
erDiagram
  User {
    uuid id PK
    bytea mobile_hash UK
    bytea mobile_enc
    bytea email_hash UK
    string status
    string locale
  }
  OtpChallenge { uuid id PK
    bytea mobile_hash
    bytea code_hash
    int attempts
    timestamptz expires_at
    timestamptz consumed_at }
  SignupSession { uuid id PK
    bytea token_hash
    bytea mobile_hash
    timestamptz expires_at }
  UserSession { uuid id PK
    bytea token_hash
    timestamptz expires_at
    timestamptz revoked_at }
  ConsentVersion { uuid id PK
    string type
    string locale
    int version }
  ConsentRecord { uuid id PK
    timestamptz granted_at
    timestamptz withdrawn_at }
  AdminUser { uuid id PK
    string email UK
    string password_hash
    bytea mfa_secret_enc }
  User ||--o{ UserSession : "has"
  User ||--o{ LoginEvent : "logs"
  User ||--o{ ConsentRecord : "grants"
  ConsentVersion ||--o{ ConsentRecord : "versions"
  User ||--o{ AccountStatusHistory : "history"
  AdminUser ||--o{ AdminSession : "has"
  AdminUser ||--o{ AdminLoginEvent : "logs"
  AdminUser ||--o{ AdminUserRole : "assigned"
  Role ||--o{ AdminUserRole : "grants"
  Role ||--o{ RolePermission : "includes"
  Permission ||--o{ RolePermission : "in"
```

`OtpChallenge` and `SignupSession` have **no foreign key to `User`** on purpose: before OTP success and eligibility, no account exists.

### 2.2 Profile, community, location, preferences

```mermaid
erDiagram
  User ||--o| Profile : "owns (one in V1)"
  Profile {
    uuid id PK
    uuid owner_user_id UK
    string profile_code UK
    date date_of_birth
    string publication_status
    string visibility
    int completeness
  }
  Profile ||--o| ProfileFamily : "has"
  Profile ||--o| ProfileCommunity : "has"
  Profile ||--o| ProfileEducation : "has"
  Profile ||--o| ProfileCareer : "has"
  Profile ||--o| ProfileLifestyle : "has"
  Profile ||--|| ProfilePrivacySetting : "has"
  Profile ||--o| PartnerPreference : "has"
  PartnerPreference ||--o{ PartnerPreferenceLocation : "prefers"
  Location ||--o{ PartnerPreferenceLocation : "referenced"
  Location |o--o{ Location : "parent of"
  Location ||--o{ Profile : "current location"
  Location ||--o{ Profile : "native location"
  CommunityValue ||--o{ ProfileCommunity : "chosen"
  Profile ||--o{ ProfileStatusHistory : "history"
  Profile ||--o{ ProfileChangeRequest : "proposed edits"
  Profile ||--o| ProfileSearchIndex : "projected to"
  User ||--o{ SavedSearch : "saves"
```

`LookupValue` (education levels, occupation types, hobbies, personality traits…) is referenced by code from the profile detail tables and is not drawn to keep the diagram readable.

### 2.3 Interests, connections, messaging, contact sharing, photos

```mermaid
erDiagram
  Profile ||--o{ Interest : "sends"
  Profile ||--o{ Interest : "receives"
  Interest {
    uuid id PK
    uuid sender_profile_id FK
    uuid receiver_profile_id FK
    string status
    timestamptz seen_at
  }
  Interest ||--o{ InterestEvent : "history"
  Interest ||--o| Connection : "creates"
  Connection {
    uuid id PK
    uuid profile_low_id FK
    uuid profile_high_id FK
    string status
  }
  Connection ||--|| Conversation : "has"
  Conversation ||--o{ ConversationMember : "members"
  User ||--o{ ConversationMember : "joins"
  Conversation ||--o{ Message : "contains"
  Connection ||--o{ ContactShareRequest : "requests"
  ContactShareRequest ||--o{ ContactShareGrant : "yields"
  ContactShareGrant ||--o{ ContactShareEvent : "history"
  User ||--o{ Shortlist : "saves"
  Profile ||--o{ Shortlist : "saved as"
  User ||--o{ UserBlock : "blocks"
  Profile ||--o{ ProfilePhoto : "has"
  ProfilePhoto ||--o{ PhotoAccessGrant : "unlocked by"
  PhotoAccessRequest ||--o| PhotoAccessGrant : "approved as"
  Profile ||--o{ PhotoAccessRequest : "receives"
```

### 2.4 Review, verification, moderation

```mermaid
erDiagram
  Profile ||--o{ ProfileReview : "reviewed in"
  ProfileReview ||--o{ ReviewEvent : "history"
  AdminUser ||--o{ ProfileReview : "assigned"
  Profile ||--o{ VerificationCase : "submits"
  VerificationCase ||--o{ VerificationEvidence : "has"
  VerificationCase ||--o{ VerificationDecision : "decided by"
  VerificationEvidence ||--o{ EvidenceAccessLog : "viewed"
  User ||--o{ Report : "files"
  Report ||--|| ModerationCase : "opens"
  ModerationCase ||--o{ ModerationAction : "actions"
  ModerationCase ||--o{ AccountRestriction : "causes"
  User ||--o{ AccountRestriction : "subject of"
  AdminUser ||--o{ ModerationAction : "performs"
```

### 2.5 Membership, payments, refunds

```mermaid
erDiagram
  SubscriptionPlan ||--o{ SubscriptionPlanVersion : "versions"
  SubscriptionPlanVersion ||--o{ PlanFeature : "grants"
  User ||--o{ Subscription : "holds"
  SubscriptionPlanVersion ||--o{ Subscription : "snapshot of"
  User ||--o{ PaymentOrder : "places"
  SubscriptionPlanVersion ||--o{ PaymentOrder : "buys"
  PaymentOrder {
    uuid id PK
    string gateway_order_id UK
    string idempotency_key
    int amount_minor
    string status
  }
  PaymentOrder ||--o{ PaymentTransaction : "attempts"
  PaymentTransaction ||--o{ Refund : "refunded by"
  Refund ||--o{ RefundEvent : "history"
  Coupon ||--o{ CouponRedemption : "redeemed"
  PaymentOrder ||--o| CouponRedemption : "uses"
  PaymentOrder ||--o{ Invoice : "documented by"
  PaymentOrder ||--o| Subscription : "activates"
```

`PaymentWebhookEvent` is deliberately standalone: it is stored before it can be matched to an order, keyed by the gateway's unique event id.

### 2.6 Notifications, privacy, support, content, audit

```mermaid
erDiagram
  User ||--o{ Notification : "receives"
  Notification ||--o{ NotificationDelivery : "delivered via"
  User ||--o{ NotificationPreference : "sets"
  User ||--o{ PushSubscription : "registers"
  User ||--o{ ActivityEvent : "performs"
  User ||--o{ DataRequest : "files"
  DataRequest ||--o{ DataExportArtifact : "produces"
  User ||--o{ SupportTicket : "opens"
  SupportTicket ||--o{ SupportMessage : "thread"
  SuccessStory ||--o{ SuccessStoryConsent : "needs"
  FaqCategory ||--o{ Faq : "groups"
  AdminUser ||--o{ AuditLog : "acts in"
```

## 3. Model plan by module (95 models, plus one deferred)

Every table also has `id`, `createdAt` and (where mutable) `updatedAt`; they are omitted below.

### Identity — `auth`, `users`, `privacy`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `User` | `mobileEnc`, `mobileHash`, `mobileVerifiedAt`, `emailEnc?`, `emailHash?`, `status` (AccountStatus), `locale`, `quietHoursStart?`, `quietHoursEnd?`, `deletedAt?` | `UNIQUE(mobileHash)`; `UNIQUE(emailHash)` where not null; idx `(status)` |
| `AccountStatusHistory` | `userId`, `from`, `to`, `reason`, `actorType`, `actorId` | idx `(userId, createdAt desc)` |
| `OtpChallenge` | `purpose`, `mobileHash`, `codeHash`, `salt`, `attempts`, `maxAttempts`, `resendCount`, `lastSentAt`, `expiresAt`, `consumedAt`, `ipHash`, `deviceId`, `providerMessageId` | idx `(mobileHash, createdAt desc)`; idx `(expiresAt)` for cleanup |
| `SignupSession` | `tokenHash`, `mobileHash`, `eligibilityAnswers`, `expiresAt` | `UNIQUE(tokenHash)`; purge job |
| `UserSession` | `userId`, `tokenHash`, `familyId`, `deviceLabel`, `ipPrefix`, `approxLocation`, `lastSeenAt`, `expiresAt`, `revokedAt`, `revokeReason` | `UNIQUE(tokenHash)`; idx `(userId, revokedAt)` |
| `LoginEvent` | `userId`, `type`, `result`, `ipPrefix`, `uaSummary`, `approxCity`, `at` | idx `(userId, at desc)` |
| `ConsentVersion` | `type`, `locale`, `version`, `contentHash`, `effectiveAt` | `UNIQUE(type, locale, version)` |
| `ConsentRecord` | `userId`, `consentVersionId`, `grantedAt`, `withdrawnAt?`, `source`, `ipHash` | idx `(userId, type)` — append-only semantics |
| `DataRequest` | `userId`, `type`, `status`, `identityVerifiedAt`, `dueAt`, `completedAt`, `rejectionReason`, `retentionNotes` | idx `(status, dueAt)` |
| `DataExportArtifact` | `requestId`, `storageKey`, `expiresAt`, `downloadedAt` | idx `(expiresAt)` |
| `RetentionHold` | `entityType`, `entityId`, `reason`, `until` | idx `(entityType, entityId)` |

### Profile — `profiles`, `family`, `community`, `preferences`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `Profile` | `ownerUserId`, `profileCode`, `createdFor`, `firstName`, `lastName`, `gender`, `dateOfBirth`, `heightCm`, `maritalStatus`, `motherTongueCode`, `languageCodes[]`, `aboutMe`, `currentLocationId`, `nativeLocationId`, `livingWith`, `willingToRelocate`, `publicationStatus`, `visibility`, `completeness`, `submittedAt`, `publishedAt`, `verificationSummary` | `UNIQUE(ownerUserId)` (one profile per account); `UNIQUE(profileCode)`; CHECK adult + height (§5); idx `(publicationStatus)`, `(gender, dateOfBirth)`, `(currentLocationId)`, `(nativeLocationId)` |
| `ProfileStatusHistory` | `profileId`, `from`, `to`, `actor`, `reason` | idx `(profileId, createdAt desc)` |
| `ProfileChangeRequest` | `profileId`, `fields` (jsonb diff of moderated fields), `status`, `reviewId?` | idx `(profileId, status)` |
| `ProfileEducation` | `profileId`, `levelCode`, `degreeCode?`, `institution?`, `specialization?` | `UNIQUE(profileId)`; idx `(levelCode)` |
| `ProfileCareer` | `profileId`, `occupationTypeCode`, `jobTitle?`, `employer?`, `industryCode?`, `workLocationId?`, `incomeRangeCode?`, `description?` | `UNIQUE(profileId)`; idx `(occupationTypeCode)` |
| `ProfileLifestyle` | `profileId`, `diet?`, `smoking?`, `drinking?`, `hobbyCodes[]`, `personalityCodes[]` | `UNIQUE(profileId)` |
| `ProfileFamily` | `profileId`, `familyType?`, `familyValues?`, `fatherOccupation?`, `motherOccupation?`, `brothers`, `brothersMarried`, `sisters`, `sistersMarried`, `aboutFamily?`, `familyLocationId?` | `UNIQUE(profileId)`. **No parent-name columns** unless OD-22 says otherwise |
| `CommunityValue` | `type` (SUBGROUP/KUL/GOTRA/DEVAK), `code`, `labels` (en/mr/hi), `status` (ACTIVE/PENDING_REVIEW/HIDDEN), `proposedByUserId?` | `UNIQUE(type, code)`; idx `(type, status)` |
| `ProfileCommunity` | `profileId`, `communityName` (fixed "Koli Mahadev"), `subgroupValueId?`, `kulValueId?`, `gotraValueId?`, `devakValueId?`, `nativeRegionText?`, `background?` | `UNIQUE(profileId)`; each field optional; "Prefer not to say" stored as `NULL` + explicit flag |
| `PartnerPreference` | `profileId`, `ageMin`, `ageMax`, `heightMinCm?`, `heightMaxCm?`, `maritalStatuses[]`, `educationLevelCodes[]`, `occupationTypeCodes[]`, `locationScope`, `flexibility`, `additionalExpectations?` | `UNIQUE(profileId)`; CHECK `ageMin >= 18 AND ageMax >= ageMin` |
| `PartnerPreferenceLocation` | `partnerPreferenceId`, `locationId` | `UNIQUE(partnerPreferenceId, locationId)` |
| `ProfilePrivacySetting` | `profileId`, `photoVisibility`, `showFullNameToConnections`, `showIncomeRange`, `showVillageToMembers`, `showEmployer` | `UNIQUE(profileId)`; defaults = most private sensible values |

### Reference & config — `locations`, `system`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `Location` | `parentId?`, `type` (COUNTRY/STATE/DISTRICT/TALUKA/LOCALITY), `code`, `nameEn`, `nameMr`, `nameHi`, `externalCode?`, `status`, `sortOrder` | `UNIQUE(parentId, code)`; idx `(parentId, type, status)`; trigram GIN on `nameEn` (+ Devanagari checked in M3 spike) |
| `LookupValue` | `category`, `code`, `labels` (en/mr/hi), `sortOrder`, `active` | `UNIQUE(category, code)` |
| `FeatureFlag` | `key`, `enabled`, `rules?` | `UNIQUE(key)` |
| `SystemSetting` | `key`, `value`, `updatedBy` | `UNIQUE(key)` |
| `OutboxEvent` | `aggregateType`, `aggregateId`, `type`, `payload`, `availableAt`, `publishedAt?`, `attempts` | partial idx `(availableAt) WHERE publishedAt IS NULL` |
| `IdempotencyKey` | `scope`, `key`, `requestHash`, `responseStatus`, `responseBody`, `expiresAt` | `UNIQUE(scope, key)` |

### Discovery & relationships — `discovery`, `interests`, `shortlists`, `conversations`, `messaging`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `ProfileSearchIndex` | `profileId` (PK), `gender`, `dateOfBirth`, `heightCm`, `maritalStatus`, `educationLevelCode`, `occupationTypeCode`, `incomeRangeCode?`, current and native `stateId/districtId/talukaId/localityId`, `familyType?`, `diet?`, `hasPhoto`, `discoverable`, `publishedAt`, `profileUpdatedAt` | indexes in §6; maintained by consumer, never written by controllers |
| `SavedSearch` | `userId`, `name`, `criteria` (jsonb), `lastUsedAt` | idx `(userId)` |
| `Interest` | `senderProfileId`, `receiverProfileId`, `status`, `message?`, `seenAt?`, `respondedAt?`, `withdrawnAt?` | CHECK not-self; **partial unique active pair** (§5); idx `(receiverProfileId, status, createdAt desc)`, `(senderProfileId, status, createdAt desc)` |
| `InterestEvent` | `interestId`, `from`, `to`, `actorUserId` | idx `(interestId, createdAt)` |
| `Shortlist` | `userId`, `targetProfileId` | `UNIQUE(userId, targetProfileId)`; idx `(userId, createdAt desc)` |
| `Connection` | `profileLowId`, `profileHighId`, `interestId`, `status` | ordered-pair CHECK + `UNIQUE(low, high)` (§5) |
| `Conversation` | `connectionId`, `lastMessageAt`, `lastMessageId` | `UNIQUE(connectionId)`; idx `(lastMessageAt desc)` |
| `ConversationMember` | `conversationId`, `userId`, `lastReadMessageId?`, `mutedUntil?`, `archivedAt?` | `UNIQUE(conversationId, userId)`; idx `(userId, archivedAt)` |
| `Message` | `conversationId`, `senderUserId`, `clientMsgId`, `body`, `status`, `deletedAt?` | `UNIQUE(conversationId, senderUserId, clientMsgId)`; idx `(conversationId, id desc)` (time-ordered ids give a cheap latest-first scan) |
| `ProfileView` *(deferred, OD-31)* | `viewerUserId`, `profileId`, `viewedAt` | not created until visitor privacy is decided |

### Media — `media`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `ProfilePhoto` | `profileId`, `kind` (MAIN/GALLERY), `status` (PENDING_SCAN/PENDING_REVIEW/APPROVED/REJECTED), `sortOrder`, `originalKeyHash`, `variantKeys` (jsonb), `width`, `height`, `bytes`, `sha256` | idx `(profileId, kind, sortOrder)`; at most one MAIN per profile (partial unique — written and tested in M6, not part of the §5 set) |
| `MediaUpload` | `profileId`, `quarantineKey`, `declaredMime`, `declaredBytes`, `status`, `expiresAt` | idx `(status, expiresAt)` |
| `PhotoAccessRequest` | `requesterProfileId`, `ownerProfileId`, `status`, `decidedAt?` | partial unique on `(requesterProfileId, ownerProfileId) WHERE status = 'PENDING'` — written and tested in M11 (not part of the §5 set) |
| `PhotoAccessGrant` | `requestId`, `photoScope` (ALL or specific ids), `revokedAt?` | idx `(requestId)` |

### Review, verification, moderation — `profile-review`, `verification`, `moderation`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `ProfileReview` | `profileId`, `revisionNo`, `status`, `assignedAdminId?`, `checklist` (jsonb), `decision?`, `reasonCode?`, `memberNote?`, `decidedAt?` | idx `(status, createdAt)` (queue), `(assignedAdminId, status)` |
| `ReviewEvent` | `reviewId`, `type`, `actorAdminId`, `note?` | append-only |
| `VerificationCase` | `profileId`, `kind` (TBD — OD-03/04), `status`, `assignedAdminId?` | idx `(status, createdAt)` |
| `VerificationEvidence` | `caseId`, `kind`, `objectKey` (private bucket), `mime`, `sha256`, `purgeAfter` | idx `(caseId)`; idx `(purgeAfter)` |
| `VerificationDecision` | `caseId`, `adminId`, `outcome`, `reasonCode`, `note?` | append-only |
| `EvidenceAccessLog` | `evidenceId`, `adminId`, `reason`, `at` | append-only |
| `UserBlock` | `blockerUserId`, `blockedUserId`, `unblockedAt?` | CHECK not-self; **partial unique active** (§5); idx `(blockedUserId)` for the reverse lookup |
| `Report` | `reporterUserId`, `subjectUserId`, `subjectType`, `subjectRef`, `category`, `description`, `excerptSnapshot` (jsonb) | idx `(subjectUserId)`, `(createdAt)` |
| `ModerationCase` | `reportId`, `status`, `priority`, `assignedAdminId?`, `restricted` (chat context) | idx `(status, priority, createdAt)` |
| `ModerationAction` | `caseId`, `adminId`, `type`, `durationDays?`, `reason` | append-only |
| `AccountRestriction` | `userId`, `type`, `startsAt`, `endsAt?`, `caseId?` | idx `(userId, endsAt)` |
| `AdminNote` | `entityType`, `entityId`, `adminId`, `note` | idx `(entityType, entityId)` |

### Contact sharing — `contact-sharing`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `ContactShareRequest` | `connectionId`, `requesterUserId`, `targetUserId`, `requestedFields[]`, `status`, `decidedAt?` | idx `(targetUserId, status)`; only one `PENDING` per connection+requester (partial unique — written and tested in M11, not part of the §5 set) |
| `ContactShareGrant` | `requestId?`, `connectionId`, `grantorUserId`, `granteeUserId`, `field` (MOBILE/EMAIL), `revokedAt?`, `revokedBy?` | **partial unique active** per grantor+grantee+field (§5) |
| `ContactShareEvent` | `connectionId`, `actorUserId`, `type` (REQUESTED/GRANTED/DECLINED/REVOKED), `field?` | append-only |

### Commerce — `subscriptions`, `payments`, `refunds`, `coupons`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `SubscriptionPlan` | `code`, `active`, `sortOrder` | `UNIQUE(code)` |
| `SubscriptionPlanVersion` | `planId`, `version`, `names` (en/mr/hi), `durationDays`, `priceMinor`, `currency`, `taxMode`, `isRecurring`, `effectiveFrom`, `retiredAt?` | `UNIQUE(planId, version)`; **immutable once any order references it** |
| `PlanFeature` | `planVersionId`, `featureKey`, `boolValue?`, `limitValue?` | `UNIQUE(planVersionId, featureKey)` |
| `Subscription` | `userId`, `planVersionId`, `status`, `startsAt`, `endsAt`, `autoRenew` (default false), `cancelledAt?`, `sourceOrderId?` | partial unique one `ACTIVE` per user (§5); idx `(status, endsAt)` |
| `PaymentOrder` | `userId`, `planVersionId`, `amountMinor`, `discountMinor`, `taxMinor`, `currency`, `couponId?`, `status`, `gateway`, `gatewayOrderId`, `idempotencyKey` | `UNIQUE(gateway, gatewayOrderId)`; `UNIQUE(userId, idempotencyKey)`; partial unique one open order per user+plan (§5) |
| `PaymentTransaction` | `orderId`, `gatewayPaymentId`, `status`, `methodType` (masked), `failureCode?`, `capturedAt?` | `UNIQUE(gatewayPaymentId)`; **no card data** |
| `PaymentWebhookEvent` | `gateway`, `eventId`, `type`, `payload` (scrubbed jsonb), `signatureValid`, `receivedAt`, `processedAt?`, `attempts`, `error?` | `UNIQUE(gateway, eventId)` |
| `Invoice` | `orderId`, `number`, `kind` (RECEIPT/TAX_INVOICE), `legalEntitySnapshot` (jsonb), `pdfKey?`, `issuedAt` | `UNIQUE(number)`; tax-invoice fields only from configured legal entity |
| `Refund` | `transactionId`, `amountMinor`, `reason`, `status`, `gatewayRefundId?`, `requestedBy`, `reviewedByAdminId?` | `UNIQUE(gatewayRefundId)`; CHECK `amountMinor > 0`; sum ≤ captured amount enforced in service under row lock |
| `RefundEvent` | `refundId`, `from`, `to`, `actor` | append-only |
| `Coupon` | `code`, `type` (PERCENT/FLAT), `value`, `maxRedemptions?`, `perUserLimit`, `validFrom`, `validTo`, `planScope[]`, `active` | `UNIQUE(code)` (case-insensitive) |
| `CouponRedemption` | `couponId`, `userId`, `orderId` | `UNIQUE(couponId, orderId)` |

### Communication — `notifications`, `email`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `Notification` | `userId`, `category`, `type`, `titleKey`, `bodyKey`, `params` (jsonb), `deepLink`, `dedupeKey?`, `readAt?`, `archivedAt?` | partial idx `(userId, createdAt desc) WHERE readAt IS NULL`; `UNIQUE(userId, dedupeKey)` |
| `NotificationPreference` | `userId`, `category`, `channel`, `enabled` (quiet hours are per user: `User.quietHoursStart/End`) | `UNIQUE(userId, category, channel)` |
| `NotificationDelivery` | `notificationId`, `channel`, `status` (QUEUED/SENT/DELIVERED/FAILED/SUPPRESSED), `provider`, `providerMessageId?`, `attempts`, `error?`, `sentAt?` | idx `(notificationId)`, `(status, createdAt)` |
| `PushSubscription` | `userId`, `endpoint`, `p256dh`, `auth`, `userAgent`, `lastSeenAt`, `revokedAt?` | `UNIQUE(endpoint)` |
| `ActivityEvent` | `userId`, `type`, `refType`, `refId`, `metadata` | idx `(userId, createdAt desc)` |
| `NotificationTemplate` | `key`, `channel`, `locale`, `subject?`, `body`, `version`, `status` | `UNIQUE(key, channel, locale, version)` |

### Support & content — `support`, `content`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `SupportTicket` | `userId?`, `guestContact?`, `category`, `status`, `priority`, `assigneeAdminId?` | idx `(status, priority, createdAt)` |
| `SupportMessage` | `ticketId`, `authorType`, `authorId?`, `body`, `internal` | idx `(ticketId, createdAt)` |
| `ContactFormSubmission` | `name`, `contact`, `topic`, `message`, `ipHash`, `spamScore` | idx `(createdAt)`; retention-limited |
| `ContentPage` | `slug`, `locale`, `title`, `blocks` (sanitised block model), `seo`, `status`, `version`, `deletedAt?` | `UNIQUE(slug, locale)` |
| `FaqCategory`, `Faq` | order, per-locale question/answer, `status` | `UNIQUE(categoryId, order)` |
| `BlogPost`, `HelpArticle` | slug, locale, body blocks, `status`, `publishedAt` | `UNIQUE(slug, locale)` |
| `LegalDocumentVersion` | `kind`, `locale`, `version`, `body`, `effectiveAt`, `reviewedBy?` | `UNIQUE(kind, locale, version)`; published only after review flag |
| `SuccessStory` | `title`, `body`, `status`, `photosAllowed`, `publishedAt?` | publish requires all consents present (service + CHECK via view) |
| `SuccessStoryConsent` | `storyId`, `participantRef`, `consentVersionId`, `grantedAt`, `withdrawnAt?` | idx `(storyId)` |

### Admin, RBAC, audit, analytics — `admin`, `rbac`, `audit`, `analytics`
| Model | Key fields | Constraints / indexes |
|---|---|---|
| `AdminUser` | `email`, `passwordHash` (Argon2id), `mfaSecretEnc`, `mfaEnrolledAt`, `status`, `lastLoginAt` | `UNIQUE(email)` |
| `AdminSession` | `adminUserId`, `tokenHash`, `ipPrefix`, `idleExpiresAt`, `absoluteExpiresAt`, `revokedAt?` | `UNIQUE(tokenHash)` |
| `AdminLoginEvent` | `adminUserId?`, `emailAttempted`, `result`, `ipPrefix`, `at` | idx `(adminUserId, at desc)` |
| `Role` | `code`, `name`, `system` | `UNIQUE(code)` |
| `Permission` | `module`, `action` (VIEW/CREATE/EDIT/APPROVE/EXPORT/DELETE) | `UNIQUE(module, action)` |
| `RolePermission` | `roleId`, `permissionId` | `UNIQUE(roleId, permissionId)` |
| `AdminUserRole` | `adminUserId`, `roleId`, `grantedBy`, `grantedAt` | `UNIQUE(adminUserId, roleId)` |
| `AuditLog` | `at`, `actorType`, `actorId`, `action`, `entityType`, `entityId`, `outcome`, `reason?`, `before?`, `after?` (redacted jsonb), `ipPrefix`, `requestId`, `prevHash?` | **append-only trigger + INSERT-only role** (§5); idx `(entityType, entityId, at desc)`, `(actorId, at desc)`, `(action, at desc)` |
| `AnalyticsDailyAggregate` | `date`, `metric`, `dimensionKey`, `value`, `suppressed` | `UNIQUE(date, metric, dimensionKey)`; counts below the suppression threshold are stored as suppressed |

## 4. Principal enums

`AccountStatus` ACTIVE · PAUSED · SUSPENDED · DELETION_PENDING · DELETED (limited-action *restrictions* are `AccountRestriction` rows, not a status — `product-requirements.md` §3 lists "RESTRICTED" as an account state; the data model stores it as a restriction row so several can coexist, and the UI presents it as a status) · `ProfilePublicationStatus` DRAFT · SUBMITTED · PENDING_REVIEW · CHANGES_REQUESTED · PUBLISHED · REJECTED · SUSPENDED · `ProfileVisibility` VISIBLE · HIDDEN · `PhotoVisibility` ALL_ELIGIBLE_MEMBERS · ACCEPTED_CONNECTIONS · ON_APPROVAL · `CreatedFor` SELF · SON · DAUGHTER · BROTHER · SISTER · OTHER_FAMILY · `Gender` MALE · FEMALE (per brief "bride/groom"; OD-34) · `MaritalStatus` NEVER_MARRIED · DIVORCED · WIDOWED · OTHER · `InterestStatus` PENDING · ACCEPTED · DECLINED · WITHDRAWN · `ConnectionStatus` ACTIVE · BLOCKED · CLOSED · `ContactField` MOBILE · EMAIL · `VerificationStatus` per brief §4.6 · `OrderStatus` CREATED · PENDING · PAID · FAILED · EXPIRED · `SubscriptionStatus` PENDING · ACTIVE · CANCELLED · EXPIRED · `RefundStatus` REQUESTED · UNDER_REVIEW · PROCESSING · COMPLETED · REJECTED · FAILED · `DataRequestStatus`, `DataRequestType`, `ModerationCaseStatus`, `NotificationChannel` (IN_APP · PUSH · EMAIL · SMS), `NotificationCategory` (7 per brief §4.14).

Family type/values, diet, smoking, drinking, locationScope and flexibility are decided as enums vs lookups in M4 once the field lists are final.

## 5. Constraints that live in the database (executed and tested)

Run against a throw-away PostgreSQL 16.15 with a passing and a failing insert for each. All behaved as intended.

```sql
-- Age: stored DOB must make the person at least 18 today; height sanity
ALTER TABLE profile ADD CONSTRAINT profile_adult_chk
  CHECK (date_of_birth <= (CURRENT_DATE - INTERVAL '18 years')::date);
ALTER TABLE profile ADD CONSTRAINT profile_height_chk
  CHECK (height_cm IS NULL OR height_cm BETWEEN 120 AND 230);

-- Interest: no self-interest; at most ONE active (PENDING or ACCEPTED) interest per unordered pair
ALTER TABLE interest ADD CONSTRAINT interest_not_self_chk
  CHECK (sender_profile_id <> receiver_profile_id);
CREATE UNIQUE INDEX interest_active_pair_uidx ON interest (
  LEAST(sender_profile_id, receiver_profile_id),
  GREATEST(sender_profile_id, receiver_profile_id))
  WHERE status IN ('PENDING','ACCEPTED');

-- Connection: canonical ordering makes (A,B) and (B,A) the same row
ALTER TABLE connection ADD CONSTRAINT connection_ordered_pair_chk
  CHECK (profile_low_id < profile_high_id);
CREATE UNIQUE INDEX connection_pair_uidx ON connection (profile_low_id, profile_high_id);

-- Blocks, contact grants, open orders, active subscription
ALTER TABLE user_block ADD CONSTRAINT user_block_not_self_chk
  CHECK (blocker_user_id <> blocked_user_id);
CREATE UNIQUE INDEX user_block_active_uidx ON user_block (blocker_user_id, blocked_user_id)
  WHERE unblocked_at IS NULL;
CREATE UNIQUE INDEX contact_grant_active_uidx
  ON contact_share_grant (grantor_user_id, grantee_user_id, field) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX payment_order_open_uidx ON payment_order (user_id, plan_version_id)
  WHERE status IN ('CREATED','PENDING');
CREATE UNIQUE INDEX subscription_one_active_uidx ON subscription (user_id)
  WHERE status = 'ACTIVE';

-- Audit log is append-only (plus: the application role gets INSERT/SELECT only)
CREATE FUNCTION audit_log_block_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$;
CREATE TRIGGER audit_log_no_update_delete BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_block_mutation();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_block_mutation();
```

| Test | Expected | Observed |
|---|---|---|
| DOB one day short of 18 | rejected | rejected |
| DOB exactly 18 years ago today | accepted | accepted |
| Height 90 cm | rejected | rejected |
| Self-interest | rejected | rejected |
| Interest A→B, then B→A while pending | second rejected | rejected |
| After A→B is DECLINED, new B→A | accepted | accepted |
| Connection inserted as (high, low) | rejected | rejected |
| Duplicate connection | rejected | rejected |
| Duplicate active block / re-block after unblock | rejected / accepted | rejected / accepted |
| Duplicate active MOBILE grant / EMAIL grant alongside | rejected / accepted | rejected / accepted |
| Second open order for same user+plan / after PAID | rejected / accepted | rejected / accepted |
| Second ACTIVE subscription / an EXPIRED one | rejected / accepted | rejected / accepted |
| `UPDATE`, `DELETE`, `TRUNCATE` on audit log | all rejected | all rejected |

Caveats: the age CHECK uses `CURRENT_DATE` (stable, not immutable) — acceptable because a person only gets older, so a dump/restore re-validates; `CURRENT_DATE` follows the database session time zone, and application sessions are forced to UTC (Prisma's pg adapter assumes UTC; a role-level `Asia/Kolkata` shifted every timestamptz read by 5½ h, so it must not be set). The constraint therefore has to use an explicit `(now() AT TIME ZONE 'Asia/Kolkata')::date` instead of `CURRENT_DATE` when it is written in M2, with a boundary test (the day someone turns 18, evaluated in IST) in M2/M4 — otherwise the DB would reject a new adult for the first 5½ hours of their birthday; the service also validates in `Asia/Kolkata`. Prisma cannot declare these objects; they ship as hand-written migration SQL with a drift test.

## 6. Discovery index plan (to be tuned with `EXPLAIN` on a seeded 100 k-row dataset in M8)

Partial indexes on `profile_search_index WHERE discoverable`:
- `(gender, date_of_birth)` — the dominant "looking for + age range" query (age filters become DOB ranges; no stored age)
- `(current_district_id, gender, published_at DESC)` and `(native_district_id, gender)`
- `(published_at DESC)` for "recently joined"; `(profile_updated_at DESC)` for "recently updated"
- `(education_level_code)`, `(occupation_type_code)`, `(marital_status)` as secondary filters
- keyset pagination on `(sort_key, profile_id)`; the viewer's block list is applied as an anti-join

Other hot paths: `interest (receiver_profile_id, status, created_at DESC)`, `(sender_profile_id, status, created_at DESC)`; `message (conversation_id, id DESC)`; `notification (user_id, created_at DESC) WHERE read_at IS NULL`; `user (mobile_hash)`; admin queues `(status, created_at)`.

## 7. Where sensitive data lives

| Data | Where | Protection |
|---|---|---|
| Mobile number | `User.mobileEnc` (display/SMS) + `mobileHash` (lookup, unique) | App-level encryption + blind index; never in logs/jobs/analytics |
| Email | `User.emailEnc` + `emailHash` | Same |
| Exact DOB | `Profile.dateOfBirth`, plus a copy in the internal `ProfileSearchIndex` (age filters are DOB-range predicates; no age is stored) | Never in any non-owner DTO (forbidden-key sweep); verification officers see it only inside a case. If a coarser copy is preferred in the index (month-start date, ±1 month accuracy at the age boundary), that is decided in M8 |
| Income range | `ProfileCareer.incomeRangeCode` | Hidden by default (`ProfilePrivacySetting.showIncomeRange`) |
| Photos | Private bucket; DB holds keys and metadata only | Signed URLs, per-request authorization |
| Verification evidence | Separate private bucket; DB holds metadata | Access-logged, purge date set at upload |
| Messages | `Message.body` | Provider-level encryption at rest; access via policy or scoped moderation case |
| MFA secrets | `AdminUser.mfaSecretEnc` | App-level encryption |
| Payment credentials | **Never stored** | Hosted fields at the gateway |

Redis queue payloads carry reference IDs only. The search projection contains no contact fields and no free text; it holds the date of birth only for the age filter, is internal to the API, and is never returned directly (every result goes through `ProfileProjection`).

## 8. Erasure and retention hooks

Each module that owns member data implements `exportFor(userId)` and `eraseFor(userId)`; `privacy` calls them in a fixed order. Records under a retention duty (`PaymentOrder`, `PaymentTransaction`, `Invoice`, `Refund`, `ModerationCase`, `AuditLog`) are not erased; their member link is minimised (pseudonymous user reference) once the retention window decided in OD-16 allows. `RetentionHold` can freeze erasure for an entity. A purge scheduler enforces: OTP challenges 24 h, signup sessions on expiry, quarantine uploads, export artifacts 7 d, verification evidence at `purgeAfter`.

## 9. Migrations and seeds

- One migration per module slice, reviewed as SQL; `prisma migrate deploy` runs as a separate deploy step; CI runs `prisma migrate diff` to detect drift and the constraint-existence test.
- Seeds: **development/demo only** (`apps/api/prisma/seed/dev`), never run in production and clearly labelled sample data. Reference data (roles, permissions, consent types, feature flags, lookup values, Maharashtra locations) ships as **idempotent reference seeds** separate from demo data.
- Location import: `scripts/import-locations` reads an approved dataset into `Location` with English/Marathi/Hindi names; source and licence recorded in the decision log (OD-26).

## 10. Open modelling questions

1. Parents' names, sibling detail depth, and which family fields exist (OD-22).
2. Whether profile ID digits are random or generated by a keyed permutation (OD-20).
3. Which profile fields are *moderated* and need `ProfileChangeRequest` instead of edit-in-place (OD-05).
4. Whether verified-community status is a per-profile flag, a separate case type, or both (OD-03/04).
5. Message retention after a connection ends or a member is deleted (OD-30).
6. Gender options beyond bride/groom (OD-34).
