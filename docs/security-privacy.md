# Security & Privacy Implementation Plan

Matrimonial profiles contain exactly the kind of data people most fear exposing: identity, family, photos, location, income and private conversations. Security and privacy are product requirements, not a late phase. Numeric limits below are **proposed starting defaults** to be tuned with real traffic; they are not claims about any standard.

> No legal-compliance claim (DPDP Act, IT Rules, tax, SMS regulation) is made here. Items needing counsel are tagged **[LEGAL]** and tracked as OD-16.

## 1. Data classification

| Class | Examples | Handling |
|---|---|---|
| **C4 — highest** | Mobile number, email, private photos, message bodies, verification evidence, MFA secrets, gateway secrets | App-level encryption where noted, strict policy checks, access logged, never in logs/jobs/analytics, never cached publicly |
| **C3 — personal** | Name, exact DOB, family details, income range, native village, community fields, location | Visible only per matrix (§3); stored once, projected through one function |
| **C2 — internal** | Moderation notes, audit logs, internal metrics | Role-restricted; audit logs append-only |
| **C1 — public** | Brand assets, public CMS content, legal text | Public bucket / CDN allowed |

## 2. Threat model (summary)

| Threat | Examples | Primary controls |
|---|---|---|
| Account takeover | OTP brute force, SIM-swap, session theft | OTP limits, re-OTP for sensitive actions, revocable hashed sessions, login alerts |
| SMS abuse / toll fraud | Pumping OTP requests to premium ranges | +91-only by default, per-number/IP/device limits, CAPTCHA after threshold, spend alarms, provider-side fraud filters |
| Enumeration & scraping | Walking profile codes, name lookup, mass viewing | Non-sequential public codes, no name search, per-viewer view caps, generic "unavailable", rate limits, bot challenge on signup |
| IDOR / broken access control | Guessing IDs of photos, conversations, invoices | Policy + projection on every route; authorization-matrix tests; UUIDv7 internal IDs; ownership-scoped queries |
| Private image leakage | Direct bucket URLs, CDN caching, CSS-blurred originals | Private buckets, per-request authorization, 60 s signed URLs, `no-store`, server-generated blurred thumbnails |
| Harassment / off-platform pressure | Repeated contact requests, abusive messages | Block, report, rate limits, scoped moderator access, restrictions |
| Payment fraud / double charge | Forged redirects, replayed webhooks | Server-side pricing, signature verification, idempotency, reconciliation |
| Insider misuse | Admin browsing members, exporting data | Least-privilege RBAC, masked fields, audited reveals, four-eyes on exports/deletion/role changes |
| Injection / XSS | Free-text fields, messages, CMS | Zod validation, output encoding, no raw HTML (CMS uses a sanitised block model), strict CSP |
| Data loss | Bad migration, deletion bug | PITR backups, tested restore, migrations reviewed and run as a separate step |

Limitation to state honestly in user-facing guidance: a platform cannot stop a viewer from copying what they legitimately see (screenshots) or from using details after they are shared.

## 3. Field visibility matrix (the contract for `ProfileProjection`)

Tiers: **Anon** = logged out · **Member** = logged-in, eligible, not connected · **Conn** = active mutual connection · **Owner** · Admin access is separate (§10).
✓ = shown if the owner provided it · — = never returned · ◐ = conditional.

| Field | Anon | Member | Conn | Owner | Notes |
|---|---|---|---|---|---|
| Any real member data | — | | | | Public pages show static sample cards only |
| Profile code (KM-…) | — | ✓ | ✓ | ✓ | Non-sequential (ADR-010) |
| Name | — | first name + last initial | full name (owner can restrict) | full | **OD-19**; Stitch screens show full names pre-connection — corrected |
| Exact DOB | — | — | — | ✓ | Only age is ever returned to others |
| Age, height, marital status | — | ✓ | ✓ | ✓ | |
| Gender, mother tongue, languages | — | ✓ | ✓ | ✓ | |
| About me, personal intro | — | ✓ | ✓ | ✓ | Moderated text |
| Education level, degree | — | ✓ | ✓ | ✓ | Institution name: Conn |
| Profession / occupation | — | ✓ | ✓ | ✓ | Employer name: Conn, owner-controlled |
| Annual income range | — | ◐ | ◐ | ✓ | Hidden by default; owner opt-in |
| Current city / district | — | ✓ | ✓ | ✓ | |
| Ancestral taluka / district / state | — | ✓ | ✓ | ✓ | |
| Ancestral village | — | ◐ | ✓ | ✓ | Member tier only if owner widens it |
| Community subgroup, Kul, Gotra, Devak | — | ✓ | ✓ | ✓ | Each optional; member may clear any time |
| Family type, values, parents' occupations, siblings | — | ✓ | ✓ | ✓ | Parents' **names**: not collected / never shown (audit A-09) |
| Lifestyle (diet, smoking, drinking, hobbies) | — | ✓ | ✓ | ✓ | |
| Partner preferences | — | ✓ | ✓ | ✓ | |
| Main photo | — | per photo setting | ✓ if setting allows | ✓ | Locked → blurred server thumbnail |
| Other photos | — | per setting + grant | per setting + grant | ✓ | |
| Mobile number | — | — | only fields with an **active grant** | ✓ | Per-field consent (FR-CON-01) |
| Email | — | — | only with an **active grant** | ✓ | |
| Last active, online status | — | — | — | ✓ | Not exposed in V1 |
| Verification status | — | ◐ | ◐ | ✓ | Only when the badge flag is on |
| Profile views / visitors | — | — | — | ◐ | Feature deferred |
| Helper/creator details (`createdFor` relation) | — | — | — | ✓ | Label only; no helper contact data |

Block and unavailability: if either side blocked the other, or the profile is not discoverable, the response is the same generic *unavailable* result as a non-existent code.

## 4. Authentication and OTP
| Control | Default (as built in M2) |
|---|---|
| Code | 6 digits from a CSPRNG |
| Storage | Keyed HMAC of the code (server key, bound to the number and purpose); never plaintext, never logged; constant-time comparison |
| Expiry | 5 minutes; a new challenge for the same number and purpose replaces the previous one; single use |
| Verify attempts | 5 per challenge, then the challenge is dead (`OTP_TOO_MANY_ATTEMPTS`) |
| Resend | 30 s cooldown **per number, across both purposes**, measured from the last send (`OTP_COOLDOWN`, with `Retry-After`); ≤ 5 sends / number / hour and ≤ 10 / day (`OTP_SEND_LIMIT`) |
| Rate limits (per hour) | `otp-request` 20 / IP (counts every request, including ones answered by the cooldown) · `otp-device` 10 / device cookie `kmm_did` · `otp-verify` 60 / IP · `signup-eligibility` 30 / IP · `signup-complete` 10 / IP. Counters live in Redis for an hour; they are never flushed or raised to make a test pass |
| Bot challenge | Always on `SIGNUP`; on `LOGIN` after 3 requests / IP / hour. Only a no-op verifier exists today: it accepts anything in development and test, and **the API refuses to start in production with it**. A real provider (e.g. Turnstile) is a launch blocker |
| Country | +91 only until OD-29 says otherwise |
| Anti-enumeration | `POST /auth/otp/request` returns the same `200 { resendAfterSeconds }` for known and unknown numbers; response time is padded to a floor (`OTP_MIN_RESPONSE_MS`); for `LOGIN` with an unknown number a phantom challenge is stored and no SMS is sent. Only a person who has just proved they hold the number learns the outcome (`LOGIN` or `SIGNUP`) |
| Signup session | After a verified `SIGNUP`: a 30-minute session in the `kmm_signup` cookie (HttpOnly, hashed token). A "No" to either eligibility question deletes it and clears the cookie in the same response; nothing else is stored |
| Account creation | The `user` row is created only after OTP, both eligibility declarations **and** explicit acceptance of the current Terms and Privacy versions. One transaction writes the user, draft profile, consents, an audit row and the first session. The age and community declarations are attached by the server, not the client. A replayed request returns the saved answer and sets **no** login cookie |
| Sensitive re-auth | Fresh OTP (≤ 10 min) required for: change mobile, export data, delete account, change email. **Not built yet** |
| Sessions | Opaque random token, only its hash stored; cookie `km_session` in development and `__Host-km_session` in production. Idle 30 days, absolute 90 days (members) — long on purpose for elders on shared family phones, mitigated by re-OTP for sensitive actions and a visible session list; revocable instantly. Logout ends the session on the server. CSRF: the token from `GET /me/session` in `X-CSRF-Token`, tied to that one session |
| Logs and audit | No log line or audit row ever holds an OTP, a mobile number, a token or a full IP address (IPs are stored as a /24 or /48 prefix). Audit is append-only; a failed audit write never blocks a request, except for `SIGNUP_COMPLETED` |
| Provider | Adapter with `console` (development only) and the chosen SMS provider; **production refuses to start with `console`**. India transactional SMS typically needs sender-ID and template registration — confirm with the provider (OD-01, OD-29) |
| Development demo login | `DEMO_OTP_CODE` (six digits) gives the reserved numbers +91 99999 00000 to 00009 a fixed code; every other number stays random. **Production refuses to start if it is set** |
## 5. Transport, headers, CSRF, secrets

- TLS 1.2+ everywhere, HSTS with preload once stable; secure cookies with `__Host-` prefix; `SameSite=Lax`; CSRF header + `Origin` check on unsafe methods.
- Headers: CSP (nonce-based, no inline scripts, allow only the payment provider's documented script/frame origins — verify at integration), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `frame-ancestors 'none'`, `Permissions-Policy` (camera only when the photo feature needs it; geolocation off), COOP.
- CORS: explicit allow-list; no wildcard with credentials.
- Secrets: managed secret store, never in the repo or frontend bundle; `.env.example` holds placeholders; separate keys per environment; rotation documented; secret scanning in CI.
- Encryption at rest: provider disk/bucket encryption **plus** application-level envelope encryption (AES-256-GCM, key id versioned, key from KMS/secret store) for mobile, email, MFA secrets and evidence metadata. Mobile numbers get a separate **HMAC blind index** for uniqueness and lookup (ADR-013).

## 6. Authorization

See `architecture.md` §6.3. Additional rules:
- Knowing a profile code, photo ID, conversation ID or invoice number never authorizes access; every read resolves the viewer tier first.
- Every endpoint carries a policy decorator; a CI test walks the route table and **fails if any route lacks one** or is missing from the authorization matrix.
- Admin endpoints require an admin session **and** a named permission; menus hidden in the UI are cosmetic.

## 7. Media security

Private buckets for photos and evidence · random object keys, no listing, no enumeration · upload to quarantine with size/type conditions · magic-byte validation, pixel limits, EXIF/GPS stripping, re-encode · signed URLs ≈ 60 s with `Cache-Control: private, no-store` · authorization on **every** request · private images bypass the Next image optimizer and any shared CDN · service worker never caches them · deletion removes all derivatives and the quarantine copy · verification evidence: separate bucket, watermarked viewer, downloads disabled, every view logged, auto-purge date set at upload.

## 8. Messaging, contact sharing, safety

- Chat exists only inside an `ACTIVE` connection; every send re-checks connection + block state in the database; idempotent by `clientMsgId`; rate limits per sender and per conversation.
- No message bodies in logs, push lock-screens or email previews. Message bodies are protected by encryption at rest at the provider level; restricted decryption/inspection only through a moderation case (scoped excerpt), with the access recorded. App-level encryption of messages is deferred (a conscious trade-off — moderators need scoped access, and search in-conversation must work).
- Contact sharing: `ContactShareGrant` per field; the **only** code path that returns mobile/email to another member reads grants at request time; revocation stops future reads. Every request, grant, decline and revoke is an append-only event.
- Reports: reporter identity is never shown to the reported member; chat reports snapshot a scoped excerpt into the case; moderators see only the excerpt unless escalated; escalated full-thread access is audited.
- Account restrictions (warn, restrict, suspend 14/30 days, permanent) are recorded with reason and are reviewable.

## 9. Payments

Server-side pricing from an immutable plan version · signature verification of client confirmation **and** webhooks (raw body) · unique gateway event id + idempotent handler · payment state ≠ subscription state · pending orders block duplicate orders and are reconciled by a job · no PAN/CVV/UPI PIN/bank credentials stored, logged or handled — card entry stays inside the gateway's hosted fields · receipts are not tax invoices; tax-invoice fields come from the configured legal entity **[LEGAL]** · refund `COMPLETED` only on gateway confirmation · financial exports restricted and audited.

## 10. Admin security and audit

| Control | Default |
|---|---|
| Accounts | Separate `admin_user`; no shared accounts; invited by Super Admin |
| Auth | Argon2id password + **TOTP MFA mandatory** (passkeys later); lockout and alerts; the Stitch ZIP has **no admin sign-in/MFA screens** — to be designed |
| Sessions | Idle 20 min, absolute 8 h; separate cookie; admin host only; optional IP allow-list |
| Authorization | RBAC: module × view / create / edit / approve / export / delete; least privilege; Finance cannot read messages; Content cannot read payments; Support has masked data and no evidence access |
| Masking | Mobile/email masked by default; "reveal" needs a reason and is audited |
| Four-eyes | Role changes, data exports, deletion processing and refunds above a threshold need a second approver. The approval-request model and endpoints are **not yet in `database-model.md`**: they are designed in M5 and added there. Until they exist, these actions are limited to Super Admin and fully audited |
| Audit log | Append-only (`INSERT`-only DB role + trigger blocking UPDATE/DELETE), `prevHash` chain for tamper evidence, shipped to write-once storage later. Records approvals/rejections, verification decisions, suspensions, refunds, plan changes, role changes, exports, data requests, deletions, evidence views, reveals. **Never** stores OTPs, passwords, tokens or payment credentials |
| Analytics | Aggregates only with small-cell suppression (counts below a threshold are hidden) |

## 11. Security verification plan

1. **Authorization matrix tests** — every endpoint × {anon, member, connected member, blocked member, owner, each admin role}; generated from the route table so new routes cannot skip it.
2. **IDOR suite** — user B against user A's profile, photos, conversations, interests, invoices, data requests.
3. **Privacy projection tests** — snapshot of each DTO per tier against the §3 matrix; test that contact fields never appear without an active grant.
4. **Block tests** — bidirectional effect on search, profile, interest, chat, sockets.
5. **OTP tests** — expiry, attempts, resend, enumeration (identical responses/timing within tolerance), rate limits.
6. **Webhook tests** — bad signature, replay, out-of-order events.
7. **Media tests** — spoofed MIME, oversized pixels, EXIF stripped, locked-photo response is the blurred derivative, no public URL.
8. **Service-worker test** — private responses never enter Cache Storage.
9. **Tooling** — dependency audit, secret scanning, CodeQL/SAST on PRs, DAST before pilot, **independent penetration test before public launch**.

## 12. Privacy: consent, rights, retention, deletion

**Consent records.** `ConsentVersion` (document type, locale, version, hash) + `ConsentRecord` (user, version, granted/withdrawn, source, ip hash). Types: Terms, Privacy Policy, community declaration, 18+ declaration, photo-rights declaration, marketing (optional, separate, off by default), cookies (per category). Consent checkboxes are never pre-checked (audit A-03).

**Cookies and analytics.** Essential only until the visitor opts in; analytics/marketing scripts do not load before consent; PostHog or any other tool is blocked until OD-18 is decided.

**Data-subject requests** (`DataRequest` state machine in `product-requirements.md` §3):
- *Export:* OTP re-verification → job builds a ZIP (JSON + CSV; PDF later) of the member's own profile, interests (counterparty shown only as the requester could already see them), own messages, consents, sessions, payments → single-use signed link, expires in 7 days.
- *Correction:* routed to the profile edit flow; sensitive identity fields go through review.
- *Deletion:* OTP → `DELETION_PENDING` (profile hidden immediately, sessions revoked, optional grace window to cancel **[LEGAL]**) → admin retention check (open reports, payment/tax records, legal holds) → purge job removes profile, photos (all derivatives), shortlist, saved searches, notification data, push subscriptions; messages are deleted or replaced by a "deleted member" placeholder in the other party's history **[LEGAL]**; the user row becomes a tombstone. Records with a retention duty (financial, safety/moderation, audit) are kept for the legally determined period and then purged. Deletion ≠ subscription cancellation. Backups age out on the backup retention schedule.
- Every state change is audited and visible to the member.

**Retention table (placeholders — values need counsel):** OTP challenges 24 h · login events 12 months · sessions until expiry + 30 d · messages while connection exists · deleted-account tombstone TBD · payments/invoices per tax law TBD · moderation records TBD · audit logs TBD · verification evidence: purge at decision + TBD days · export artifacts 7 d.

## 13. Operations

Structured logs with redaction (OTP, tokens, mobile, email, DOB, message bodies, payment data) · Sentry scrubbing rules · alerts on OTP volume anomalies, webhook failures, queue backlog, error spikes · PITR backups + **restore drill before pilot** · storage lifecycle rules (quarantine purge, export expiry) · incident response runbook skeleton: detect → triage severity → contain (revoke sessions, rotate keys, disable flag) → assess data exposure → notify as required **[LEGAL]** → post-mortem.

## 14. Abuse and scraping controls

Per-viewer daily profile-view cap with progressive friction · signup CAPTCHA · rate limits per route class (OTP, auth, search, profile views, interest sends, contact requests, messages, reports) · interest cool-down after decline (OD-21) · optional detection of phone numbers/links in first messages to warn senders (post-MVP) · suspicious-pattern flags raised only from real signals.

## 15. Open items that need owner or counsel input

Name display pre-connection (OD-19) · village visibility default · parents' names (OD-22) · retention periods and deletion grace window (OD-16) · SMS sender/DLT (OD-29) · message retention after connection ends (OD-30) · grievance-officer/contact details to publish (placeholders only until supplied) · whether admins may ever read full threads outside a report (default: no).
