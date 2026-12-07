# Design Archive Audit — Stitch ZIP

Status: **Milestone 0 (audit)** · Audited: 2026-12-05 · Source: `stitch_koli_mahadev_matrimony_platform_1.zip`

This audit was produced by (1) extracting the archive into an isolated folder, (2) reading the whole design-system file, (3) running a script over all 97 `code.html` files to extract text, headings, form fields, images, classes and scripts, and (4) reading the full visible text of every desktop screen plus the mobile counterparts of every group. Findings marked **measured** came from the script; the rest from reading.

---

## 1. Archive facts

| Item | Result |
|---|---|
| Folders | 99 = 97 screen folders (`code.html`) + 2 image folders (`*.png/screen.png`) |
| Design system | `koli_mahadev_matrimony_design_system.md` (read in full) |
| `components/` folder referenced by the design system | **Not present** (confirmed). Components are re-derived from tokens + screens (see `design-system.md`) |
| Visible text across all screens | ≈ 18,700 words |
| Tailwind config | **Identical in all 97 files** (measured: 1 distinct hash). Matches the design-system YAML token-for-token. No token drift. |
| Token discipline | Good (measured): 0 uses of `backdrop-*`, 0 generic Tailwind palette classes, 0 arbitrary `[#hex]` classes |
| Images | 126 `<img>`, **all hosted on `lh3.googleusercontent.com`** (Stitch-hosted sample photos). They are not in the ZIP and must never be shipped. 6 have no `alt`. |
| Sage Valmiki art | 2 files, 1254×1254 px, 2.0 MB and 1.7 MB, **opaque white background** (not transparent) |
| Scripts | `cdn.tailwindcss.com` in every file; **608 inline `onclick` handlers**; 103 `data-stitch-vh` attributes — all prototype scaffolding |
| Fonts/icons | Google Fonts (Playfair Display, Inter, Noto Sans Devanagari) + **Material Symbols** icon font from Google CDN. 116 distinct icon names, 738 uses |
| `lang` attribute | `en` on all 97 files, including pages with Devanagari content |

### Screen groups and desktop/mobile coverage

| Group | Desktop | Mobile | Total | Notes |
|---|---|---|---|---|
| Auth & onboarding (01–08): welcome, enter mobile, OTP, eligibility, account ready, login, error states, loading states | 8 | 8 | 16 | Complete pairs |
| Profile wizard (9 steps) | 9 | 9 | 18 | Complete pairs |
| Member core: dashboard, discovery, detailed profile, interests, messaging & consent | 5 | 5 | 10 | Complete pairs |
| Notifications & activity: centre, activity feed, PWA push/install prefs, email library & push previews, chat privacy | 5 | 5 | 10 | `notifications_01` and `notifications_04` are logical pairs under different file names |
| Membership & payments: plans, checkout & states, my membership/history/receipt/cancel | 3 | 3 | 6 | Mobile versions are thin (see §4) |
| Settings: overview/personal/language, privacy/photo/contact/blocked, notifications/security, data/consent/delete/support | 4 | 4 | 8 | Mobile versions are index-level only |
| Public website: homepage + 7 content groups (about/how, stories, FAQ/contact, legal/SEO, community/process/why, safety/guidelines/cookies, knowledge hub/help/error pages) | 8 | 8 | 16 | Complete pairs |
| PWA & responsive: splash/onboarding, install/app shell, permissions/Capacitor, offline/network states (all mobile-only) + responsive-adaptation overview (desktop) | 1 | 4 | 5 | Mobile-only is expected for PWA states |
| Admin: overview, members, approvals+verification, safety/moderation, subscriptions/payments/refunds, ops/RBAC/audit/settings | 6 | 2 | 8 | Mobile: overview queues + review/moderation only |
| **Total** | **49** | **48** | **97** | 42 logical desktop/mobile pairs + 7 desktop-only + 6 mobile-only |

Desktop-only: 6 admin screens + the responsive-adaptation overview. Mobile-only: 2 admin, 4 PWA. **No tablet (768 px) screens exist** — tablet behaviour is described in text on `mobile_to_desktop_responsive_adaptation_desktop` only.

---

## 2. Journey coverage against the brief (Journeys A–I)

| Journey | Covered by | Gaps |
|---|---|---|
| A. New registration | `homepage` → `01_welcome` → `02_enter_mobile` → `03_otp` → `04_eligibility` → `05_account_ready` → wizard 1–9 → submitted state | No UI for **Changes Requested** or **Rejected** (the member must see what to fix and resubmit). No "profile under review" banner spec on dashboard. Family-helper relationship not modelled in any screen. |
| B. Login | `06_existing_login` → `03_otp` → dashboard | No "mobile not registered" handling (must avoid account-existence leak). Session-expired shown only inside PWA shell. |
| C. Profile wizard | 9 steps, desktop + mobile, autosave indicator, Save & Exit | **No UI for additional photos** (only one main photo can be uploaded, yet the profile page shows a 4-photo gallery). No edit-after-publish / re-review flow. No per-step validation states beyond the DOB under-18 message. |
| D. Discover → interest | `search_discovery` → `detailed_member_profile` → send-interest dialog → "Interest sent / Pending" | Saved-search management minimal. Photo-locked state shown only as a text line. |
| E. Received interest | `interests_management` (accept / decline dialogs, mutual-connection success) | None material |
| F. Contact sharing | Request modal, share-fields modal (nothing pre-selected), "shared" confirmation, settings revoke list | **Requester's view** of the approved contact is missing. No declined / revoked notices. No in-chat revoke. |
| G. Membership purchase | Plans, checkout, processing/success/failure/pending, history, receipt, cancel, plan change, refund timeline | Mobile checkout lacks billing-period choice, coupon summary, tax line, recurring consent. No member-side refund request form. No upgrade/downgrade proration screen. No coupon error states. |
| H. Privacy settings | Desktop settings 02/04; consent overview | Mobile is index-level only. No consent-history list. |
| I. Safety report | Report dialogs from profile and chat; admin report workspace (scoped excerpt, warn/suspend/resolve) | No reporter acknowledgement. **No suspended-member notice / appeal screen.** |

---

## 3. Findings

Severity: **P0** = contradicts a hard rule in the brief or is legally/safety sensitive — resolve before building the screen. **P1** = fix during the rebuild. **P2** = note and handle in normal work.

### 3.1 Contradictions with the brief's privacy / trust rules

| ID | Sev | Finding | Where | Recommended resolution |
|---|---|---|---|---|
| A-01 | P0 | **Full names shown before any connection.** The brief and design system both say initials/first name for pre-connection views. | `detailed_member_profile` (header + "Full Name" row), `interests_management` ("Sneha Koli", "Pooja Bhangre"), `private_messaging` | Default to **first name + last initial** ("Priya B.") until mutual connection; owner may choose to show full name to connections. Needs owner approval (OD-19). |
| A-02 | P0 | **"Verified" claims** the platform cannot yet back: "ID Verified", "Verified Community Platform", "verified brides and grooms", "search verified community profiles", "Genuine Member Profiles", member-list "Verified" badges and a "Permitted Age & Photo Match" verification type. The brief forbids a verification badge until the method, evidence and lifecycle are agreed. | PWA splash, `public_01`, `public_02`, homepage, `wizard_08`, `admin_02/03`, `public_06` | Build the verification module but keep the badge behind a feature flag (off). Replace copy with neutral wording ("Profile reviewed before publication"). |
| A-03 | P0 | **Pre-checked consent boxes.** The final accuracy + Terms/Privacy checkbox (step 9) and the photo-permission checkbox (step 8) are `checked` by default. | `wizard_09`, `wizard_08` (desktop + mobile) | All consent controls start unchecked; submit stays disabled until the member ticks them. (Photo-privacy default `Accepted Connections` is good and can stay.) |
| A-04 | P1 | "**Strict 18+ eligibility checks**" overclaims. The brief says a checkbox plus DOB is not robust age verification. | `public_01` | Say "18+ only — you confirm your age and date of birth". |
| A-05 | P1 | **Name search** ("Search by Profile ID or name") makes it easy to look up a specific person. | `search_discovery` | Profile-ID exact-match search only; no name search in V1. |
| A-06 | P1 | **Logged-out "Explore Profiles"** and a homepage search form imply public profile search. Sample cards look like real profiles. | `homepage` | Logged-out visitors see static, clearly labelled sample cards only. Real search requires login. No member data on public pages, in sitemaps or search engines. |
| A-07 | P1 | **Profile visitors / "24 views"** — visitor privacy is unresolved in the brief (deferred feature). | `member_dashboard` | Do not build in V1; hide behind a flag. |
| A-08 | P1 | **Image-attach button** in the chat composer; the brief allows text only initially. | `private_messaging_consent` desktop | Omit. Add only after attachment security is designed. |
| A-09 | P1 | **Parents' names** (father's / mother's name) collected in step 3. Third-party personal data; the brief says avoid unnecessary third-party data. | `wizard_03` | Drop in V1, or keep optional and visible only to the owner + reviewers, never in any member-facing DTO. |
| A-10 | P1 | **"Interest received via parent profile"** implies a separate parent/helper profile type. V1 is one account = one profile; "Profile Created For" is only a label. | `interests_management` | Show a "Profile managed with family" hint derived from `createdFor`, not a second profile. |
| A-11 | P1 | **Free-text community and location fields** (village, taluka, district, Kul, Gotra, Devak, sub-community, native region) and **hard-coded district lists** (Pune, Ahmednagar, Nashik, Mumbai, Akola in the wizard; Akola, Amravati, Buldhana, Washim, Pune, Mumbai in search/home). The brief requires an admin-managed Country→State→District→Taluka→Village hierarchy and controlled vocabularies with a safe "Other". | `wizard_02/03/04/05`, `search_discovery`, `homepage` | Cascading selects fed by `/locations`; community values from `CommunityValue` with moderated "Other". |
| A-12 | P1 | **"Match" vocabulary** is used despite the voice rules ("Discover Matches", "Discover Your Perfect Match", "Matching Profiles", "Preferred Match Location", "Found Your Match", "mutual matches"). | dashboard, `05_account_ready`, homepage, search, wizard_04, stories, interests | Replace with "Discover Profiles", "Explore Profiles", "Preferred location", "Mutual connections". |
| A-13 | P2 | **Kuldaivat** is mentioned (PWA splash copy and the design-system Do's) but is not a wizard field. | PWA splash, design-system.md | Do not implement until OD-14 is answered; remove from copy meanwhile. |
| A-14 | P2 | **Unsupported claims in copy**: "100% Community Focused", "Lightweight (~2 MB)", "Members with complete family and ancestral village details receive higher quality interest matches", "Avg wait: 4 hrs". | homepage, `public_01`, PWA install, `admin_06`, `admin_01` | Remove or replace with real, measured values; never hard-code operational figures. |

### 3.2 Internal inconsistencies and sample-data errors

| ID | Sev | Finding |
|---|---|---|
| A-15 | P1 | **Checkout arithmetic is wrong**: Base ₹999, Coupon −₹100, Total ₹999 (should be ₹899, or the coupon is not applied). The pricing engine must compute totals server-side; the design cannot be copied literally. |
| A-16 | P1 | **Recurring billing contradicts itself**: checkout shows "Premium Monthly — recurring monthly billing" with an "I authorize recurring payments" box; My Membership shows "Manual renewal required"; the FAQ says "cancel auto-renewal anytime". The brief makes auto-renewal an open decision (OD-08). V1 plan: fixed-duration, manual renewal. |
| A-17 | P1 | **Profile ID formats collide**: `KM-10245`, `KM-2481`, `KM-101`, `KMM-4821`, plus `KMM-TXN-…`/`KMM-SUB-…`. The same demo member carries up to four IDs; the settings overview shows "Rahul Bute · KM-10245" while KM-10245 is "Priya Bute" elsewhere. Sequential numeric IDs also leak growth and invite enumeration. See OD-20. |
| A-18 | P1 | **Three names for one photo setting**: "All Members" (wizard), "All verified community members" (wizard help text), "All Eligible Members" (settings), "verified members" (FAQ). One enum, one label, one definition of *eligible* (OD-06). |
| A-19 | P1 | **Hide / pause / deactivate overlap**: Settings 02 offers Visible / Hidden / **Pause Profile**; Settings 04 offers Hide Profile / **Pause Account** / **Deactivate Account** / Delete; the dashboard has a "Hide profile from discovery" switch. The brief defines hide ≠ pause ≠ delete and has no "deactivate". Proposed state model in `product-requirements.md` §3; the open question is OD-28. |
| A-20 | P2 | **Duplicated fields**: preferred location captured in step 4 *and* step 7; "About Me" (step 1) and "Personal Introduction" (step 6) are both optional 500-char free text. Keep one of each. |
| A-21 | P2 | **Two meanings of "% complete"**: wizard "11% … 100% Complete" is step progress (step/9); dashboard "75% Complete" is profile completeness. Rename the wizard value ("Step 3 of 9") and compute completeness server-side. |
| A-22 | P2 | **Header location ambiguity**: profile header shows "Akola, Maharashtra" while "Current Location" is Pune (Akola is the native place). Define card/header spec: *current city/district* plus *ancestral taluka/district*, labelled. |
| A-23 | P2 | **Mobile search nav** shows Home / Search / Interests / **Shortlist** / Profile; the spec and every other mobile screen use Home / Search / Interests / **Messages** / Profile. Shortlist belongs under Profile or as a Search/Interests tab. |
| A-24 | P2 | **`page-margin: 24px`** in the spacing tokens conflicts with the narrative (32 px desktop / 16 px mobile) and the real layouts. Use 32/16 and drop the 24 px token. |
| A-25 | P2 | "**New**" on interests is a UI flag, not a status. Model as `seenAt`; the status stays PENDING. |
| A-26 | P2 | Notification centre mixes category tags and counts (an "interest accepted" item filed under Messages; different unread totals per widget). Sample data, but the category taxonomy must be fixed in the API. |
| A-27 | P2 | Gendered copy ("Review **her** family background") in a notification detail. Use neutral wording. |
| A-28 | P2 | Dates/refs in samples disagree (membership start 01 Dec vs activated 02 Dec vs "Yesterday"). Treat all as demo data. |

### 3.3 Missing screens and states (add deliberately)

**Member:** additional-photo upload/reorder/crop; photo-access request (requester side); requester's view of shared contact; contact request declined / revoked / expired notices; change-mobile-number OTP success/failure; web session-expired screen; profile *changes requested* (field-level list, edit, resubmit); profile *rejected*; "profile under review" dashboard banner; *paused* / *hidden* account landing; deletion-pending status; data-export-ready download; subscription-expiring banner; upgrade/downgrade proration; coupon error states; member refund request; suspension notice + appeal; reporter acknowledgement; empty states for messages, shortlist, saved searches.

**Public:** success-story submission + consent form; blog article template; full templates for Terms, Refund & Cancellation, Community Guidelines, Cookie Policy pages (only Privacy is sketched); help-article page; cookie-preference page (banner/modal exists).

**Admin:** admin sign-in + **MFA enrolment/challenge** (none exist, yet MFA is a stated requirement — the only trace is an "Admin MFA Requirement: Enabled" row in `admin_06`, and the sign-out link in every admin sidebar points at the *member* login page; checked by search of all 8 admin files); admin-user invite and role assignment (only a read-only matrix); support-ticket detail/reply; privacy-request processing (export/correction/deletion); success-story consent review; plan editor fields (versioning, entitlements); coupon management; location editor + bulk import; lookup/community-value management incl. approval of member "Other" values; CMS editors; feature flags; verification-evidence viewer (watermarked, access-logged); refund detail; member-detail on mobile.

**Cross-cutting:** a full **Marathi** and **Hindi** rendering of at least the wizard, search, profile and settings (only fragments exist — settings language preview, notification preferences, admin campaign preview) so Devanagari overflow can be tested; **tablet 768 px** layouts; **dark mode** (Tailwind `darkMode: 'class'` is configured and a "Dark Launch Variant" splash exists, but the design system defines no dark tokens).

### 3.4 Mobile coverage is much thinner than desktop

Measured visible text, mobile vs desktop, for pairs where mobile has under ~40 % of desktop content:

| Pair | Desktop words | Mobile words |
|---|---|---|
| Settings 02 privacy/photo/contact/blocked | 269 | 47 |
| Settings 03 notifications/security | 219 | 41 |
| Settings 04 data/consent/delete | 261 | 79 |
| Checkout & payment states | 272 | 52 |
| Public 03 FAQ/contact | 300 | 55 |
| Public 04 legal/SEO | 214 | 68 |
| My membership/history/receipt | 236 | 72 |
| Membership plans | 329 | 105 |
| Notifications 03 PWA/preferences | 498 | 96 |
| Notifications & chat privacy | 147 | 58 |

Mobile versions of these are *index screens*; the sub-screens (photo-access approvals, contact-sharing list, login activity, receipt, notification matrix, …) must be designed as stacked mobile pages or bottom sheets from the desktop content. Admin mobile covers 2 of the 8 admin areas — recommended scope: **admin is desktop-first**, with mobile limited to overview queues and review/moderation as designed.

### 3.5 Prototype artefacts to strip (do not port)

Tailwind CDN script and inline config · 608 inline `onclick` handlers · state-switcher UI ("Active / Loading / Empty / Error", "Simulate Allow / Block", "Reset to Super Admin", "Preview / Empty State") · "PROTOTYPE" labels · `data-stitch-*` attributes · `lh3.googleusercontent.com` images · Google CDN fonts/icons · all sample members, IDs, counts, amounts and testimonials · `.example` support email and "Demo Ref" strings.

### 3.6 Accessibility, i18n and contrast (measured)

- **147 of 433** form controls have no programmatic label (no `for`/wrapping label/`aria-label`); **9** icon-only buttons lack `aria-label`.
- `focus:` variants appear in only **9 of 97** files; **0** files reference `prefers-reduced-motion` although the design system requires it.
- `lang="en"` on every page — set per locale; Devanagari text needs `lang="mr"`/`"hi"`.
- WCAG contrast of the design tokens (computed): body text and button text pass comfortably (maroon/ivory **10.9:1**, charcoal/ivory **14.6:1**, gold-text/ivory **6.2:1**, charcoal on gold fill **4.9:1**). **Two token uses fail:**
  - `outline #7A7672` on ivory is **4.31:1** — below 4.5:1 for placeholder/helper text on `surface`. Use `on-surface-variant` (8.96:1) for placeholders, or place inputs on white (4.50:1).
  - `outline-variant #E7E1DC` on ivory is **1.24:1** — fine as a decorative card hairline, but **fails the 3:1 non-text requirement for input/checkbox/radio borders**. Control borders must use `outline` (4.31:1 ≥ 3:1).
  - Antique gold as *text* on ivory is only **3.0:1** — keep it for fills/icons ≥ 24 px; small text uses `gold-text`.

### 3.7 Asset gaps

- Sage Valmiki PNGs are square and **opaque white**, so they will look like a white box on the ivory `#FFF9F1` canvas. Request transparent PNG/WebP or SVG, then ship responsive AVIF/WebP (< 200 KB each).
- No logo, app-icon or favicon files. PWA screens use a Material Symbol (`diversity_2`) as a stand-in. A 192/512 maskable icon set and a logo (SVG) are needed.
- The generated hero couple photos, poster art and icon concepts mentioned in the brief are **not in this ZIP**. Supply them if they should be used; otherwise the hero uses a neutral illustrated placeholder (no stock or fabricated faces).

---

## 4. Screen → route → backend-module map

Routes live under `/[locale]/…` (locale prefix always present — see ADR-009). Admin lives under `/admin/…` on its own host.

| Design screens | Next.js route(s) | Main backend modules |
|---|---|---|
| `homepage` | `/` | content |
| `public_01` About/How it works · `public_05` Community/Process/Why | `/about`, `/how-it-works`, `/community`, `/why-choose-us` | content |
| `public_02` Success stories | `/success-stories` | content (consent) |
| `public_03` FAQ & Contact | `/faq`, `/contact` | content, support |
| `public_04` Legal | `/privacy-policy`, `/terms`, `/refund-policy` | content (legal versions), privacy |
| `public_06` Safety, guidelines, cookies | `/safety`, `/community-guidelines`, `/cookie-policy` | content, privacy (cookie consent) |
| `public_07` Knowledge hub, help, errors | `/blog`, `/blog/[slug]`, `/help`, `not-found`, `error`, maintenance, offline | content, support |
| `01_welcome` … `05_account_ready`, `06_existing_login`, `07/08` states | `/register`, `/register/verify`, `/register/eligibility`, `/register/complete`, `/login`, `/login/verify` | auth, users, privacy (consent) |
| `wizard_01…09` | `/onboarding/profile/[step]` (`personal`, `community`, `family`, `location`, `education-career`, `lifestyle`, `preferences`, `photos-privacy`, `preview`) | profiles, community, family, locations, preferences, media, profile-review |
| `member_dashboard` | `/dashboard` | profiles, discovery, interests, shortlists, notifications, subscriptions |
| `search_discovery` | `/discover`, `/discover/saved` | discovery, locations |
| `detailed_member_profile` | `/profiles/[profileCode]` | profiles, discovery, interests, shortlists, moderation, media |
| `interests_management` | `/interests` (tabs: received/sent/connections) | interests, conversations |
| `private_messaging_consent`, `notifications_chat_privacy` | `/messages`, `/messages/[conversationId]` | conversations, messaging, contact-sharing, moderation |
| `notifications_01/02` | `/notifications`, `/activity` | notifications |
| `notifications_03` | `/settings/notifications`, PWA onboarding cards | notifications (push), settings |
| `notifications_04` | admin template library (not member-facing) | notifications, email |
| `membership_plans`, `checkout`, `my_membership` | `/membership`, `/membership/checkout`, `/membership/history` | subscriptions, payments, refunds, coupons |
| `settings_01…04` | `/settings`, `/settings/profile`, `/settings/privacy`, `/settings/photos`, `/settings/contact-sharing`, `/settings/blocked`, `/settings/language`, `/settings/notifications`, `/settings/security`, `/settings/data`, `/settings/account` | users, privacy, media, contact-sharing, moderation, auth |
| `pwa_*`, `device_permissions`, `offline_*`, `mobile_to_desktop_*` | PWA shell, install prompt, service worker, offline page | (client) |
| `admin_01…08` | `/admin`, `/admin/members`, `/admin/reviews`, `/admin/verification`, `/admin/moderation`, `/admin/billing`, `/admin/operations`, `/admin/roles`, `/admin/audit`, `/admin/settings` | admin, rbac, audit, analytics, all domain modules via admin facades |
