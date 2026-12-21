# API Contracts

REST over HTTPS at `/api/v1`, plus one Socket.IO namespace for realtime. This document fixes the **conventions, DTO tiers, endpoint catalogue, error codes and realtime protocol**. It is the plan the OpenAPI document is generated against — it is not the OpenAPI document itself. Request/response schemas are written once as Zod schemas in `packages/validation`, exposed through `nestjs-zod`, emitted as OpenAPI, and consumed by the typed client in `packages/api-client` (ADR-005). A contract test fails CI if the emitted `openapi.json` changes without the committed snapshot being updated.

Phase column = milestone in `implementation-roadmap.md`. Policy column = the access mode (§3). Every route carries a policy decorator; a CI test walks the route table and fails on any route without one (security-privacy.md §6).

## 1. Conventions

| Topic | Rule |
|---|---|
| Base path & origin | `/api/v1`. Browsers reach it **same-origin** with the web app (edge rewrite or path routing — architecture.md §7), so the host-only `__Host-` session cookie applies. The admin app has its own host and its own cookie; admin routes live under `/api/v1/admin/*` and are rejected on the member host (and the reverse) |
| Versioning | Additive changes only inside `v1` (new optional fields, new endpoints). Removal or meaning change → `v2`; the old version answers with `Deprecation` and `Sunset` headers for a published period. Clients ignore unknown fields |
| Content type | `application/json; charset=utf-8`. Uploads go straight to object storage via presigned POST, never through the API |
| Success envelope | `{ "data": <payload> }` for single resources; `{ "data": [ … ], "page": { "nextCursor": "…" \| null, "limit": 20 } }` for lists. No bare arrays at the top level |
| Error envelope | `{ "error": { "code": "INTEREST_COOLDOWN", "message": "…", "details": { … }, "requestId": "…" } }`. `code` is a stable machine value (§6) — the web app maps `errors.<CODE>` to translated copy; `message` is English, for logs and developers only. HTTP status follows §6 |
| Validation errors | HTTP 422, `code: VALIDATION_FAILED`, `details.fields: [{ path: "dateOfBirth", code: "AGE_MIN_18", params: { min: 18 } }]` — per-field codes, never prose, so the Marathi and Hindi UIs can localise |
| Pagination | Cursor-based. `?limit=` (default 20, max 50) and `?cursor=` (opaque base64url of a keyset tuple; clients must not parse it). Offset pagination is not offered on any member-facing list. A tampered cursor → 400 `CURSOR_INVALID` |
| Sorting / filtering | Whitelisted `sort` and filter parameters per endpoint; unknown parameters → 400, not silently ignored |
| Idempotency | Mutations marked **IK** require an `Idempotency-Key` header (UUID, ≤ 64 chars). Stored 24 h per `(scope, key)` with a request hash: same key + same body → the original response is replayed; same key + different body → 422 `IDEMPOTENCY_KEY_REUSED`; missing → 428 `IDEMPOTENCY_KEY_REQUIRED`. Message sends use `clientMsgId` instead (§8) |
| Optimistic concurrency | Profile step saves require `If-Match: "<version>"` (the `version` returned by the last read/write). Stale → 412 `VERSION_CONFLICT` with the current version. Prevents a family helper and the candidate from silently overwriting each other |
| Auth transport | Members: `__Host-km_session` cookie (web) or `Authorization: Bearer` (native, later). Same opaque token either way (ADR-003). Unsafe methods (POST/PUT/PATCH/DELETE) additionally require the CSRF header `X-CSRF-Token` (value from `GET /me/session`) **and** a matching `Origin`; Bearer requests are exempt from CSRF but not from anything else. The token comes from `GET /me/session` (`csrfToken`), is tied to that one login session, and is sent as `X-CSRF-Token`; a missing or wrong token answers 403 `CSRF_FAILED`. In development the cookie is `km_session`; in production it is `__Host-km_session` |
| Rate-limit headers | `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` on limited routes; `Retry-After` (seconds) on every 429. Limits are keyed by user, IP, device id and target as appropriate (defaults in §7) |
| Correlation | Request `X-Request-Id` is accepted if it is a UUID, otherwise generated; returned on every response and in `error.requestId`; propagated into logs, jobs and Sentry |
| Language | Locale from `Accept-Language`, overridden by the signed-in member's `locale`. Reference data returns `label` in the resolved locale; admin endpoints return `labels: { en, mr, hi }`. User-generated text is never translated |
| Formats | Timestamps ISO 8601 UTC (`2026-12-05T10:15:00.000Z`). Dates of birth `YYYY-MM-DD`, writable only by the owner and never returned to anyone else. Money `{ "amountMinor": 99900, "currency": "INR" }` — display formatting is the client's job. Phone numbers E.164 (`+919876543210`) |
| Identifiers | Other members are addressed by **`profileCode`** in URLs and bodies, never by a database id. Own resources use UUIDs. Knowing any id grants nothing — authorization is resolved on every call |
| Caching | Authenticated responses: `Cache-Control: private, no-store`. Public reference/config and CMS responses: `ETag` + short `max-age`. Media endpoints: `private, no-store` (security-privacy.md §7) |
| Docs | OpenAPI JSON at `/api/docs-json` and Swagger UI at `/api/docs` in dev and staging only; production serves neither. The committed snapshot is the reviewable artifact |
| Unavailable-vs-forbidden | Where revealing existence would leak information (blocked, hidden, unpublished, paused, someone else's conversation or photo), the response is **404 with the same body and timing as a non-existent resource** (`PROFILE_UNAVAILABLE`, `NOT_FOUND`) — never 403 |

## 2. DTO tiers

DTOs are built **field by field** by `ProfileProjection.project(viewer, target)` (`apps/api/src/policies`, the L8 composition layer in `module-map.md`, reviewed together with the `profiles` module). Entities are never spread or serialised directly. Four tiers match the visibility matrix in security-privacy.md §3 (Member / Connection / Owner):

| DTO | Returned by | Contents (summary) |
|---|---|---|
| `ProfileCardDto` | search results, dashboard, shortlists, interests lists, conversation headers | `profileCode`, `displayName` (first name + last initial — OD-19), `age`, `heightCm`, `maritalStatus`, `currentLocation` (district, state labels), `educationLevel`, `occupation`, optional `communitySubgroup`, `photo: { state: NONE \| VISIBLE \| LOCKED \| REQUESTABLE \| REQUESTED, url?, lockedThumbUrl? }`, `verification` (only when the badge flag is on), viewer-relative flags `isShortlisted`, `interest: { state: NONE \| SENT \| RECEIVED \| CONNECTED \| COOLDOWN, interestId? }` |
| `ProfilePreviewDto` | `GET /profiles/{profileCode}` for a **non-connected member** | Card + about me, languages, mother tongue, ancestral taluka/district/state, community values the owner shared, family type/values, parents' occupations, siblings, lifestyle, partner preferences, income range **only if** owner opted in, village **only if** owner widened it. `viewerTier: "MEMBER"` |
| `ProfileFullDto` | same endpoint for an **active connection** | Preview + full name (unless owner restricted it), institution, employer (if shared), ancestral village, photo gallery per setting + grants, and `contact: { mobile: ContactFieldState, email: ContactFieldState }`. `ContactFieldState = { state: NOT_AVAILABLE \| NOT_REQUESTED \| REQUESTED \| GRANTED \| DECLINED \| REVOKED, value?: string }` — `value` is present **only** when `GRANTED`. `viewerTier: "CONNECTION"` |
| `ProfileOwnerDto` | `GET /me/profile` | Everything the member entered, including exact DOB, `createdFor`, wizard `steps` state, `completeness`, `version`, `publication` (status, review feedback, pending change requests), `visibility`, privacy settings. `viewerTier: "OWNER"` |

Contract tests enforce the boundary:
1. Per-tier **key-set snapshot** — adding a field to a tier is a reviewed diff.
2. A **forbidden-key sweep** over every non-owner response in the e2e suite: `dateOfBirth`, `mobile*`, `email*` (outside `GRANTED` contact), any parent name, `ownerUserId`, object keys, `*Hash`, `*Enc`, raw signed-URL hosts other than the configured media host.
3. An **unavailable-equivalence test**: blocked / hidden / unpublished / non-existent codes produce byte-identical bodies.

## 3. Policy modes

| Policy | Meaning |
|---|---|
| `public` | No session. Rate-limited per IP; CAPTCHA where noted |
| `signup` | Valid signup session (after OTP, before account creation) |
| `member` | Valid member session, account `ACTIVE` (and not restricted for the action — `AccountRestriction` checked) |
| `member:any-status` | Member session even if `PAUSED` or `DELETION_PENDING` (settings, export, resume, session list) |
| `member+reauth` | `member` **and** a fresh OTP within 10 minutes (`REAUTH_REQUIRED` otherwise) |
| `member+published` | `member` and own profile `PUBLISHED` and visible (discovery, interests, messaging) |
| `admin:<module>.<action>` | Admin session with MFA **and** that named permission (RBAC) |
| `webhook` | Signature verified over the raw body; no session |

`member+published` is a policy, not a role: a member with an unpublished profile can edit it and read the site but cannot search or send interests. The reason is returned as `PROFILE_NOT_PUBLISHED` with the publication status so the UI can explain it.

## 4. Endpoint catalogue

### 4.1 System and reference data (`system`, `locations`, `community`)
| Method & path | Policy | Purpose | Phase |
|---|---|---|---|
| `GET /health/live`, `GET /health/ready` | public (ready is internal-network only) | Liveness / readiness (DB, Redis, queue) | M1 |
| `GET /system/config` | public | Client-safe flags and settings: supported locales, `verificationBadge`, `paymentsEnabled`, maintenance mode, CAPTCHA site key. ETag-cached | M1 |
| `GET /lookups/{category}` | public | Education levels, occupation types, income ranges, hobbies, personality traits, family types… `?locale` | M3 |
| `GET /locations?parentId=&type=&q=` | public | Children of a node, or trigram search by name in the resolved locale | M3 |
| `GET /locations/{id}/ancestors` | public | Breadcrumb for rendering a stored selection | M3 |
| `GET /community-values?type=` | public | Active subgroup / Kul / Gotra / Devak values with labels | M3 |
| `POST /community-values/proposals` | member | Propose an "Other" value (enters `PENDING_REVIEW`; the member's own profile shows it, others do not until approved) | M4 |

### 4.2 Authentication and account creation (`auth`, `users`, `privacy`)

Built in M2. Request and response bodies are the Zod schemas in `packages/validation/src/auth.ts`; the registry in `packages/validation/src/routes.ts` generates the OpenAPI types.

| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `POST /auth/otp/request` | public + CAPTCHA | `{ mobile, locale, purpose: SIGNUP \| LOGIN, captchaToken? }` → `200 { resendAfterSeconds }`. **Identical for known and unknown numbers**: an unknown number on `LOGIN` gets no SMS and the same answer in the same time (`OTP_MIN_RESPONSE_MS`). The bot challenge is always required for `SIGNUP` and for `LOGIN` after 3 requests from one IP in an hour; a failed or missing challenge is `CAPTCHA_FAILED`. A new code for a number is allowed 30 s after the last send, counted across purposes (`OTP_COOLDOWN`, with `Retry-After`); limits are 5 per number per hour and 10 per day (`OTP_SEND_LIMIT`). There is no `challengeId`: the code is bound to the number and purpose | M2 |
| `POST /auth/otp/verify` | public | `{ mobile, purpose, code }` → `200 { outcome: LOGIN \| SIGNUP }`. `LOGIN` (an account exists): the `km_session` cookie is set. `SIGNUP` (no account): the 30-minute `kmm_signup` cookie is set. Clients route by **`outcome`**, not by the purpose they asked for. Errors: `OTP_INVALID` (400, `details.attemptsLeft`) · `OTP_EXPIRED` (400) · `OTP_TOO_MANY_ATTEMPTS` (429, after 5 wrong tries) | M2 |
| `POST /auth/signup/eligibility` | signup | `{ isAdult, isKoliMahadevMember }` → `200 { next: "COMPLETE" }`. Both must be `true`; any `false` answers 422 `ELIGIBILITY_NOT_MET`, deletes the signup session and clears its cookie in the same response, and stores nothing else. Answering Yes again is harmless. No or unknown session: 401 `UNAUTHENTICATED` or `SESSION_EXPIRED` | M2 |
| `POST /auth/signup/complete` | signup, IK | `{ createdFor: SELF \| SON \| DAUGHTER \| BROTHER \| SISTER \| OTHER_FAMILY, locale, consents: [{ consentVersionId }] }` → `201 { created: true }`. The `Idempotency-Key` header is required. It needs the eligibility answers first (else 409 `ELIGIBILITY_REQUIRED`) and exactly the current Terms and Privacy versions for the body's `locale` (omitted: 422 `CONSENT_REQUIRED`; unknown, stale or duplicate: 422 `VALIDATION_FAILED` with `fields: [{ path: "consents", code: "invalid_consent_version" }]`). The server records the age and community declarations itself. One transaction creates the user, the draft profile, the consents, an audit row and the first session; the login cookie is set and the signup cookie cleared. 409 `CONFLICT`: the number is already registered, or the signup session was already used. **A replay of the same key returns the saved answer with the header `Idempotent-Replayed` and sets no login cookie**, so a client must check `GET /me/session` afterwards | M2 |
| `GET /me/session` | member | `200 { account: { id, status, locale }, csrfToken }`; 401 `UNAUTHENTICATED` or `SESSION_EXPIRED` when nobody is logged in. Sessions end after 30 days idle or 90 days in all | M2 |
| `POST /auth/logout` | member:any-status | Ends the current session on the server and clears the cookie → `200 { loggedOut: true }`. Needs the CSRF header | M2 |
| `GET /legal/consents/current` | public | `200 { consents: [{ id, type, locale, version, contentHash, effectiveAt }] }` for all four types (TERMS, PRIVACY, AGE_DECLARATION, COMMUNITY_DECLARATION) in all three locales. It returns ids and hashes, not the consent text | M2 |
| `POST /auth/reauth/otp/request`, `POST /auth/reauth/otp/verify` | member:any-status | Fresh-OTP step-up → `{ freshUntil }`. **Not built yet**: planned for the first screens that need it | later |
| `POST /auth/realtime-ticket` | member | `{ ticket, expiresInSeconds: 30 }` single-use (§8) | M10 |

Other cookies: `kmm_did` is a long-lived device cookie used only for the per-device OTP limit. No cookie, code, mobile number or token is ever put in a URL or a log.

### 4.3 Account and settings (`users`, `auth`, `notifications`, `privacy`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `GET /me/session` | member:any-status | Session context: account status, locale, `csrfToken`, `freshUntil?`, unread counts | M2 |
| `GET /me` | member:any-status | Account summary: locale, account status, profile summary (`profileCode`, publication status, completeness), entitlements | M2 |
| `PATCH /me` | member:any-status | `{ locale }` | M2 |
| `GET /me/entitlements` | member | Feature entitlements (free-plan stub from M8) | M8 |
| `GET /me/sessions` · `DELETE /me/sessions/{id}` · `POST /me/sessions/revoke-others` | member:any-status | Device list with approximate location; revocation is immediate | M13 |
| `GET /me/login-activity` | member:any-status | Recent logins/failed attempts | M13 |
| `POST /me/mobile-change/request` · `POST /me/mobile-change/verify` | member+reauth | OTP to the **new** number; old number notified | M13 |
| `PUT /me/email` · `POST /me/email/verify` | member+reauth | Optional email (notifications only) | M12 |
| `POST /me/account/pause` · `POST /me/account/resume` | member:any-status | Pause = account status `PAUSED`: removed from discovery, new interests and messages disabled, essential notices only (product-requirements.md §3). Whether paused members keep read access to existing chats is open — OD-28 | M13 |
| `GET /me/consents` · `POST /me/consents/{type}/withdraw` | member:any-status | History and withdrawal of optional consents | M13 |
| `GET /me/notification-preferences` · `PUT /me/notification-preferences` | member | Per category × channel + quiet hours | M12 |
| `GET /me/blocked` | member | Blocked list (cards without photos) | M10 |
| `GET /me/contact-sharing/history` | member | Grants given and received with timestamps | M11 |

### 4.4 Profile — owner side (`profiles`, `family`, `community`, `preferences`, `profile-review`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `GET /me/profile` | member | `ProfileOwnerDto` incl. `version`, wizard `steps`, `completeness` | M4 |
| `PUT /me/profile/steps/{stepKey}` | member, `If-Match` | Autosave one wizard step. `stepKey` ∈ `personal`, `community`, `family`, `location`, `education-career`, `lifestyle`, `preferences`, `photos-privacy`. Step 9 (`preview`) is not a write: it is `GET /me/profile/preview` followed by `POST /me/profile/submit`. Drafts accept partial data, type-checked always; completeness rules apply at submit. On a **published** profile, moderated fields create a `ProfileChangeRequest` and the response carries `reviewRequired: true` (OD-05). Returns `{ step, completeness, version }` | M4 |
| `GET /me/profile/preview` | member | Exactly what a non-connected member would see (`ProfilePreviewDto`), with edit anchors | M4 |
| `POST /me/profile/submit` | member, IK | `{ accuracyDeclaration: true, consents: [{ consentVersionId }] }` → 202. `PROFILE_INCOMPLETE` lists missing fields; declarations never default to true | M6 |
| `GET /me/profile/review` | member | Review status, `reasonCode`, requested changes, history of decisions the member may see | M7 |
| `POST /me/profile/resubmit` | member, IK | After `CHANGES_REQUESTED` | M7 |
| `PATCH /me/profile/visibility` | member+published | `{ visible: boolean }` hide/unhide from discovery (separate from account pause — ADR-017) | M13 |
| `GET /me/privacy-settings` · `PUT /me/privacy-settings` | member | Photo visibility (one enum, three values), share full name / income range / village / employer. Same write path as the `photos-privacy` step | M4 |
| `GET /me/partner-preferences` · `PUT /me/partner-preferences` | member | Same write path as the `preferences` step | M4 |

### 4.5 Media (`media`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `POST /me/photos/uploads` | member | `{ kind: MAIN \| GALLERY, mime, bytes }` → `{ uploadId, post: { url, fields }, expiresInSeconds }` (presigned POST with size/type conditions into the quarantine bucket) | M6 |
| `POST /me/photos/uploads/{uploadId}/complete` | member | Triggers validation/processing job → `202 { photoId, status: PENDING_SCAN }` | M6 |
| `GET /me/photos` | member | Own photos with processing/review status | M6 |
| `PATCH /me/photos/{photoId}` · `DELETE /me/photos/{photoId}` | member | Reorder, set main, delete (all derivatives removed) | M6 |
| `GET /media/photos/{photoId}/{variant}` | member (resolved per request) | Authorises on **every** request (owner · setting · grant · block · publication), then `302` to a ≈ 60 s signed URL with `no-store`. If locked, serves the **server-generated blurred thumbnail** instead; if not allowed at all, 404. `variant` ∈ `thumb`, `card`, `large` | M6 |
| `POST /photo-access/requests` | member+published, IK | `{ profileCode }` request access to hidden photos | M11 |
| `GET /photo-access/requests?direction=received\|sent` | member | Lists | M11 |
| `POST /photo-access/requests/{id}/approve` · `…/decline` · `POST /photo-access/grants/{id}/revoke` | member | Owner decisions | M11 |

### 4.6 Discovery, profiles, shortlist (`discovery`, `profiles`, `shortlists`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `GET /discovery/dashboard` | member+published | Sections: new profiles, recommended (by stated preferences only), recently updated; counts. No compatibility score | M8 |
| `GET /discovery/search` | member+published | Filters per FR-DSC-01/02, `sort` ∈ `recommended`, `recent_joined`, `recent_updated`, `age_asc`, `age_desc`, cursor pagination → `ProfileCardDto[]`. Age/height filters are ranges; unknown filters → 400. Own profile, blocked, hidden, paused, unpublished and same-gender (per the "looking for" rule) excluded server-side | M8 |
| `GET /discovery/lookup?profileCode=` | member+published | Exact Profile-ID lookup. **No name search exists** (audit A-05). Unknown / unavailable → the same 404 | M8 |
| `GET /profiles/{profileCode}` | member+published | `ProfilePreviewDto` or `ProfileFullDto` by viewer tier; `PROFILE_UNAVAILABLE` otherwise | M8 |
| `GET /saved-searches` · `POST` · `PATCH /{id}` · `DELETE /{id}` | member+published | Entitlement-gated per OD-07; `criteria` validated with the same schema as `/discovery/search` | M8 |
| `GET /shortlists` · `PUT /shortlists/{profileCode}` · `DELETE /shortlists/{profileCode}` | member+published | `PUT` is idempotent; entries whose profile becomes unavailable render as an "unavailable" card without data | M8 |

### 4.7 Interests and connections (`interests`, `conversations`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `POST /interests` | member+published, IK | `{ profileCode, message? }` (moderated, ≤ 300 chars). Errors: `INTEREST_ALREADY_ACTIVE`, `INTEREST_REVERSE_PENDING` (carries the received interest's id so the UI can offer *Accept*), `INTEREST_COOLDOWN` (with `retryAfter`), `INTEREST_LIMIT_REACHED`, `PROFILE_UNAVAILABLE` (ADR-018) | M9 |
| `GET /interests?direction=received\|sent&status=&cursor=` | member+published | Lists as cards with interest state | M9 |
| `GET /interests/{id}` | member+published | Detail + history visible to the viewer | M9 |
| `POST /interests/{id}/accept` | member+published, IK | Receiver only. **One transaction**: interest → `ACCEPTED`, `Connection` + `Conversation` + members created, events outboxed. Returns `{ interest, conversationId }` | M9 |
| `POST /interests/{id}/decline` | member+published, IK | Receiver only; sender sees a neutral "not taking this forward" status | M9 |
| `POST /interests/{id}/withdraw` | member+published, IK | Sender only, while `PENDING` | M9 |
| `POST /interests/{id}/seen` | member+published | Marks received interests seen | M9 |

### 4.8 Messaging (`conversations`, `messaging`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `GET /conversations?archived=` | member+published | Inbox: header card, last message preview (**no preview text when the member turned previews off**), unread count | M10 |
| `GET /conversations/{id}` | member+published | Header, state (`ACTIVE`/`CLOSED`), read pointers. Non-member → 404 | M10 |
| `GET /conversations/{id}/messages?before=&after=&limit=` | member+published | History; `after` is the reconnect resync path | M10 |
| `POST /conversations/{id}/messages` | member+published | HTTP fallback for send with the same `clientMsgId` semantics as the socket event. Text only, ≤ 2 000 chars (to confirm), no attachments | M10 |
| `POST /conversations/{id}/read` | member+published | `{ upToMessageId }` | M10 |
| `PATCH /conversations/{id}` | member+published | `{ archived?, mutedUntil? }` | M10 |
| `GET /conversations/{id}/search?q=` | member+published | Search within one conversation, for the participant only | M10 |

### 4.9 Contact sharing (`contact-sharing`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `POST /contact-sharing/requests` | member+published, IK | `{ conversationId, fields?: [] }` request the other member's contact. Only inside an active connection | M11 |
| `GET /contact-sharing/requests?direction=` | member+published | Pending/decided lists | M11 |
| `POST /contact-sharing/requests/{id}/decide` | member+published, IK | `{ approve: { mobile: boolean, email: boolean } \| null }`. **Nothing pre-selected** — the client must send explicit booleans; `null` declines (connection continues) | M11 |
| `POST /contact-sharing/grants/{id}/revoke` | member+published | Stops future sharing only; recorded with who/when | M11 |

### 4.10 Safety (`moderation`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `POST /blocks` · `DELETE /blocks/{profileCode}` | member, IK | Effective in both directions immediately: closes the conversation, hides from discovery, removes shortlist, revokes grants and photo access | M10 |
| `POST /reports` | member, IK | `{ subjectType: PROFILE \| MESSAGE \| PHOTO, subjectRef, category, description? }`. For a message, the server snapshots a scoped excerpt around it into a restricted case; the reporter is never shown case outcome details beyond "reviewed" | M10 |

### 4.11 Notifications and activity (`notifications`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `GET /notifications?category=&unread=&cursor=` | member:any-status | In-app centre | M7 (skeleton), M12 |
| `GET /notifications/unread-count` | member:any-status | Badge count | M7 |
| `POST /notifications/{id}/read` · `POST /notifications/read-all` · `POST /notifications/{id}/archive` | member:any-status | | M12 |
| `GET /activity?cursor=` | member | The member's **own** chronological history only | M12 |
| `PUT /push-subscriptions` · `DELETE /push-subscriptions/{id}` | member | Web Push registration (`endpoint`, keys) — only after an explicit user gesture | M12 |

### 4.12 Membership and payments (`subscriptions`, `payments`, `refunds`, `coupons`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `GET /plans` | public | Active plan versions with localised names and entitlements — **no hard-coded prices in clients** | M17 |
| `GET /subscriptions/current` | member | Plan, status, `endsAt`, `autoRenew` (false by default), entitlement summary | M17 |
| `POST /subscriptions/current/cancel` | member | Keeps benefits until period end | M17 |
| `POST /payments/quote` | member | `{ planVersionId, couponCode? }` → server-computed `{ subtotal, discount, tax, total }` with a short-lived `quoteId`. `COUPON_INVALID` is the single code for every coupon failure | M17 |
| `POST /payments/orders` | member, IK | `{ quoteId, expectedTotalMinor }` → recomputes; mismatch → 409 `PRICE_CHANGED`; returns the gateway checkout parameters (public key id, gateway order id) | M17 |
| `POST /payments/orders/{id}/confirm` | member | Client reports completion with the gateway signature; server **verifies the signature and still waits for the webhook/lookup** before activating; returns `PENDING` honestly if unconfirmed | M17 |
| `GET /payments/orders/{id}` · `GET /payments/orders` | member | Status polling and history | M17 |
| `GET /payments/orders/{id}/receipt` | member | Receipt (and tax invoice when the legal entity is configured) as a signed, short-lived download | M17 |
| `POST /refunds` · `GET /refunds` · `GET /refunds/{id}` | member | Request and track; completes only on gateway confirmation | M17 |
| `POST /webhooks/razorpay` | webhook | Raw-body signature check → store `PaymentWebhookEvent` (unique event id) → 200 fast → process in the worker, idempotent | M17 |

### 4.13 Privacy and data rights (`privacy`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `POST /privacy-requests` | member+reauth, IK | `{ type: EXPORT \| CORRECTION \| DELETION, details? }` | M13 |
| `GET /privacy-requests` · `GET /privacy-requests/{id}` | member:any-status | Status, due date, outcome, any retained-record explanation | M13 |
| `GET /privacy-requests/{id}/download` | member+reauth | Single-use signed link to the export artifact (expires after 7 days) | M13 |

### 4.14 Support and public content (`support`, `content`)
| Method & path | Policy | Purpose / notes | Phase |
|---|---|---|---|
| `GET /content/pages/{slug}` · `GET /content/faqs` · `GET /content/blog` · `GET /content/blog/{slug}` · `GET /content/help` · `GET /content/legal/{kind}` · `GET /content/success-stories` | public | Sanitised block model per locale; ETag-cached | M14 |
| `GET /content/sitemap` | public | Source for the generated sitemap (published pages only) | M14 |
| `POST /support/contact` | public + CAPTCHA | Guest contact form; abuse-protected, retention-limited | M14 |
| `GET /support/tickets` · `POST /support/tickets` · `GET /support/tickets/{id}` · `POST /support/tickets/{id}/messages` | member:any-status | Member tickets (own only) | M14 |

### 4.15 Admin (`admin`, `rbac`, `audit`, `profile-review`, `verification`, `moderation`, `support`, `content`, …)
All under `/api/v1/admin`, admin host only. Permissions are `<module>.<action>` with actions `VIEW, CREATE, EDIT, APPROVE, EXPORT, DELETE`. Every state-changing call writes an `AuditLog` row in the same transaction; viewing sensitive objects writes one too.

| Method & path | Permission | Purpose | Phase |
|---|---|---|---|
| `POST /admin/auth/login` · `POST /admin/auth/mfa/verify` · `POST /admin/auth/mfa/enroll` · `POST /admin/auth/logout` | public (rate-limited, lockout) / admin | Password (Argon2id) + mandatory TOTP; no OTP-by-SMS for admins; new admins are invited, not self-registered | M5 |
| `GET /admin/me` | any admin | Identity, roles, permission set (UI hides what the user cannot do; the server enforces regardless) | M5 |
| `GET/POST/PATCH /admin/admins` · `POST /admin/admins/{id}/deactivate` · `…/reset-mfa` | `admin.*` | Admin lifecycle | M5 |
| `GET/POST/PATCH /admin/roles` · `GET /admin/permissions` | `rbac.*` | Role and permission management | M5 |
| `GET /admin/audit-logs?actor=&entity=&action=&from=&to=` | `audit.VIEW` | Audit viewer; `EXPORT` is separate and itself audited | M5 |
| `GET /admin/review/queue` · `POST /admin/review/{id}/claim` · `…/approve` · `…/request-changes` · `…/reject` | `profile-review.*` | Review workflow with checklist; approval = publication only | M7 |
| `GET /admin/profiles/{id}` | `profiles.VIEW` | Reviewer view (includes data members cannot see — each open is audited) | M7 |
| `GET/POST/PATCH /admin/locations` · `POST /admin/locations/import` | `locations.*` | Hierarchy management and import | M3 |
| `GET/POST/PATCH /admin/lookups/{category}` · `GET/PATCH /admin/community-values` | `system.*` / `community.*` | Controlled vocabularies and "Other" moderation | M3–M4 |
| `GET /admin/users` · `GET /admin/users/{id}` · `POST /admin/users/{id}/suspend` · `…/restore` | `users.*` | Account actions, always with `reason` | M10 |
| `GET /admin/reports` · `GET /admin/moderation/cases/{id}` · `POST …/actions` | `moderation.*` | Reports queue, restricted chat excerpts, warn/suspend/restrict | M10 |
| `GET /admin/verification/cases` · `GET …/{id}` · `GET …/evidence/{evidenceId}/view` · `POST …/decide` | `verification.*` | Case handling; evidence viewer is watermarked, downloads off, every view logged (flow post-MVP) | post-MVP |
| `GET/POST/PATCH /admin/plans` · `GET /admin/payments` · `POST /admin/refunds/{id}/review` · `GET/POST/PATCH /admin/coupons` | `subscriptions.*`, `payments.*`, `refunds.*`, `coupons.*` | Commerce back office | M17 |
| `GET/POST/PATCH /admin/content/*` · `POST /admin/content/{id}/publish` | `content.*` | CMS with draft/published states | M14 |
| `GET /admin/support/tickets` · `POST …/reply` · `…/assign` · `…/close` | `support.*` | Support desk | M14 |
| `GET /admin/privacy-requests` · `POST …/{id}/advance` | `privacy.*` | Data-rights workflow | M13 |
| `GET/PUT /admin/settings` · `GET/PUT /admin/feature-flags` | `system.*` | Runtime configuration | M5 |
| `GET /admin/analytics/overview` · `…/funnel` | `analytics.VIEW` | Aggregated, small-cell-suppressed metrics only | M16 |

## 5. Request lifecycle (per call)

correlation id → rate limit → session resolve → CSRF/Origin (unsafe, cookie auth) → policy guard (account status, restrictions, publication) → Zod validation → idempotency lookup (IK routes) → application service (transaction, outbox) → projection to the correct DTO tier → envelope + headers. Failures are mapped by one exception filter to the error envelope; stack traces and SQL never leave the server.

## 6. Error catalogue

HTTP statuses: 400 malformed · 401 unauthenticated · 403 authenticated but not permitted · 404 absent **or deliberately indistinguishable from absent** · 409 state conflict · 412 stale `If-Match` · 413 too large · 415 unsupported type · 422 validation / semantic · 428 required precondition header missing · 429 rate limited · 5xx server.

| Group | Codes (status) |
|---|---|
| Generic | `BAD_REQUEST` (400) · `CURSOR_INVALID` (400) · `VALIDATION_FAILED` (422) · `UNAUTHENTICATED` (401) · `SESSION_EXPIRED` (401) · `FORBIDDEN` (403) · `NOT_FOUND` (404) · `CONFLICT` (409) · `VERSION_CONFLICT` (412) · `IDEMPOTENCY_KEY_REQUIRED` (428) · `IDEMPOTENCY_KEY_REUSED` (422) · `PAYLOAD_TOO_LARGE` (413) · `UNSUPPORTED_MEDIA_TYPE` (415) · `RATE_LIMITED` (429) · `INTERNAL` (500) · `SERVICE_UNAVAILABLE` (503) · `MAINTENANCE` (503) |
| Auth | `OTP_INVALID` (400, `details.attemptsLeft`) · `OTP_EXPIRED` (400) · `OTP_TOO_MANY_ATTEMPTS` (429) · `OTP_COOLDOWN` (429, `Retry-After`) · `OTP_SEND_LIMIT` (429) · `SMS_UNAVAILABLE` (503) · `CAPTCHA_FAILED` (400) · `CSRF_FAILED` (403) · `ELIGIBILITY_NOT_MET` (422) · `ELIGIBILITY_REQUIRED` (409) · `CONSENT_REQUIRED` (422) · `UNAUTHENTICATED` / `SESSION_EXPIRED` (401) also cover a missing or ended signup session. Planned, not built: `REAUTH_REQUIRED` (403), `COUNTRY_NOT_SUPPORTED` (422) |
| Account state | `ACCOUNT_PAUSED` (403) · `ACCOUNT_SUSPENDED` (403) · `ACCOUNT_DELETION_PENDING` (403) · `ACCOUNT_RESTRICTED` (403, `details.restriction`) |
| Profile | `PROFILE_NOT_PUBLISHED` (403, `details.publicationStatus`) · `PROFILE_NOT_EDITABLE` (409, e.g. while under review) · `PROFILE_INCOMPLETE` (422, `details.missing`) · `PROFILE_UNAVAILABLE` (404) · `OWN_PROFILE` (422) |
| Discovery / entitlements | `ENTITLEMENT_REQUIRED` (403, `details.feature`) · `SAVED_SEARCH_LIMIT` (409) |
| Interests | `INTEREST_ALREADY_ACTIVE` (409) · `INTEREST_REVERSE_PENDING` (409, `details.interestId`) · `INTEREST_COOLDOWN` (409, `retryAfter`) · `INTEREST_NOT_PENDING` (409) · `INTEREST_LIMIT_REACHED` (429) |
| Messaging | `CONNECTION_CLOSED` (409) · `MESSAGE_TOO_LONG` (422) · `MESSAGE_RATE_LIMITED` (429) |
| Media | `UPLOAD_TOO_LARGE` (413) · `UPLOAD_TYPE_NOT_ALLOWED` (415) · `UPLOAD_REJECTED` (422, after processing) · `PHOTO_LIMIT_REACHED` (409) |
| Contact sharing | `CONTACT_NOT_CONNECTED` (404) · `CONTACT_REQUEST_PENDING` (409) · `CONTACT_FIELD_NOT_AVAILABLE` (422) |
| Commerce | `PLAN_NOT_AVAILABLE` (404) · `COUPON_INVALID` (422) · `PRICE_CHANGED` (409) · `ORDER_ALREADY_OPEN` (409) · `PAYMENT_SIGNATURE_INVALID` (422) · `PAYMENT_PENDING` (202 body state, not an error) · `REFUND_NOT_ELIGIBLE` (422) |
| Privacy | `DATA_REQUEST_ALREADY_OPEN` (409) · `EXPORT_EXPIRED` (410) |
| Admin | `ADMIN_MFA_REQUIRED` (401) · `ADMIN_MFA_INVALID` (401) · `ADMIN_LOCKED` (423) · `PERMISSION_DENIED` (403) · `REVIEW_ALREADY_CLAIMED` (409) · `REVIEW_NOT_ASSIGNED` (403) |

Codes are declared once in `packages/constants`; the web app has a test that every code has a translation in all three locales.

## 7. Default rate limits (starting values — tuned in M16 against the pilot)

| Scope | Default |
|---|---|
| OTP request / verify | Per security-privacy.md §4 (30 s resend, 5/h and 10/day per number, 20/h per IP, 5 verify attempts per challenge) |
| Authenticated API, general | 120 requests / min / member |
| `discovery/search` | 30 / min / member |
| `discovery/lookup` | 10 / min / member (anti-scraping — Profile-ID guessing is the main abuse path) |
| `GET /profiles/{code}` | 60 / min / member, plus a daily distinct-profile ceiling that triggers a soft review flag, not a hard block |
| Interests sent | per-day cap by entitlement; 10 / hour burst |
| Messages | 30 / min / member, 10 / min / conversation |
| Reports | 10 / day / member |
| Admin login | 5 / 15 min / account and 20 / 15 min / IP, then lockout |
| Webhooks | Not user-rate-limited; signature-gated, body-size-capped |

## 8. Realtime protocol (Socket.IO)

REST is the **source of truth**; the socket is a delivery optimisation. Anything that arrives by socket can be recovered by REST after a reconnect.

**Connection.** Namespace `/realtime`. The client calls `POST /auth/realtime-ticket`, then connects with `auth: { ticket }`. The ticket is single-use, bound to the session id, valid 30 seconds. The server consumes it (Redis `GETDEL`), loads the session, and joins the socket to `user:{userId}`. A socket without a valid ticket is disconnected during the handshake. Horizontal scaling uses the Redis adapter.

**Authorisation.** Joining `conv:{conversationId}` is an explicit `conversation.join` event, authorised server-side each time (`conversations.authorize`: membership, active connection, no block, account not restricted). On block, report-driven restriction, session revocation or account suspension the server removes the sockets from the rooms and emits the event below; revoked sessions are disconnected.

| Direction | Event | Payload | Notes |
|---|---|---|---|
| C→S | `conversation.join` / `conversation.leave` | `{ conversationId }` | ack `{ ok }` or `{ ok:false, code }` |
| C→S | `message.send` | `{ conversationId, clientMsgId, body }` | `clientMsgId` is a client UUID; the server stores `UNIQUE(conversationId, senderUserId, clientMsgId)`, so a retry returns the original message. ack `{ ok:true, message }` or `{ ok:false, code }` (`CONNECTION_CLOSED`, `MESSAGE_TOO_LONG`, `MESSAGE_RATE_LIMITED`). The UI shows *sent* only after this ack |
| C→S | `message.read` | `{ conversationId, upToMessageId }` | Updates the read pointer; read receipts to the other side only if both members allow them |
| S→C | `message.new` | `{ conversationId, message }` | To members of that room only |
| S→C | `message.status` | `{ conversationId, messageId, status }` | `DELIVERED` / `READ` (if receipts enabled) |
| S→C | `conversation.updated` | `{ conversationId, lastMessageId, unreadCount }` | Inbox refresh without bodies |
| S→C | `conversation.closed` | `{ conversationId, reason: "BLOCKED" \| "CLOSED" }` | Reason is deliberately coarse |
| S→C | `notification.new` · `notification.unread` | `{ id, category, titleKey, params, deepLink }` · `{ count }` | **No message text** in notifications |
| S→C | `interest.updated` | `{ interestId, status }` | Lists refresh |
| S→C | `session.revoked` | `{}` then disconnect | Settings "log out", suspension |

Not in V1: typing indicators, presence/online status, last-active (matrix §3 marks them not exposed), attachments. Heartbeat and reconnect backoff are Socket.IO defaults with jitter; on reconnect the client re-joins rooms and calls `GET …/messages?after=<lastSeenId>`.

Message bodies never appear in logs, queue payloads, push notifications, email or Sentry breadcrumbs.

## 9. Webhooks and callbacks

| Endpoint | Rules |
|---|---|
| `POST /webhooks/razorpay` | Raw body kept for HMAC verification with the webhook secret; invalid signature → 400 and an alert metric; store first (unique `(gateway, eventId)`), acknowledge 200, process asynchronously; processing is idempotent and order-insensitive; unknown event types stored and ignored; reconciliation job fetches `PENDING` orders from the gateway on a schedule |
| SMS provider delivery receipts | Optional, adapter-specific; update `OtpChallenge.providerMessageId` status only; never alter verification state |
| SES bounce/complaint notifications | Via SNS-signed callback; updates suppression state for the address and `NotificationDelivery` |

## 10. Contract testing

- Schema snapshot of `openapi.json` (CI fails on unreviewed change).
- Generated client compiles against every consumer in `apps/web`.
- Each endpoint has: a success test, an unauthenticated test, a wrong-owner/wrong-tier test, and a validation test; state-machine endpoints add an illegal-transition test; IK endpoints add replay and body-mismatch tests.
- DTO tier tests and the forbidden-key sweep (§2).
- Route-table walker: every route has a policy decorator and an entry in the authorization matrix (security-privacy.md §6).
- Socket tests: ticket reuse/expiry, unauthorised join, post-block delivery denied, duplicate `clientMsgId`, resync after disconnect.
