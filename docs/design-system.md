# Design System — Koli Mahadev Matrimony

Source of truth: `koli_mahadev_matrimony_design_system.md` from the Stitch ZIP (read in full) cross-checked against the Tailwind config embedded in all 97 screens (identical in every file). This document records the tokens, the corrections this project applies, the component inventory re-derived from the screens, and the rules for implementing them in `packages/ui`.

> The design system refers to canonical `components/*.html` sticker sheets (badge, button, card, input-field, typography). **They are not in the archive.** The component list below is reconstructed from the 97 screens and must be re-checked visually against them.

---

## 1. Colour tokens (exact values from the design system)

| Token | Hex | Role |
|---|---|---|
| `primary` / `deep-maroon` | `#6D1935` | Primary actions, brand authority |
| `primary-hover` | `#600E2C` | Primary hover/pressed |
| `on-primary` | `#FFF9F1` | Text/icons on primary |
| `primary-container` / `maroon-tint` | `#FFECEE` | Tinted maroon surface |
| `on-primary-container` / `maroon-deep` | `#3F0018` | Text on primary-container |
| `secondary` / `antique-gold` | `#B58A48` | Restrained accents (fills, icons ≥ 24 px) |
| `on-secondary` | `#272522` | Text on gold fill |
| `secondary-container` / `gold-tint` | `#FFEEDB` | Tinted gold surface |
| `on-secondary-container` | `#291800` | Text on gold-tint |
| `gold-text` | `#7C571A` | Small gold text/icons on light surfaces |
| `surface` / `warm-ivory` | `#FFF9F1` | Page canvas |
| `surface-container-lowest` / white | `#FFFFFF` | Interactive cards, profile previews |
| `surface-container-low` | `#F6F0E8` | Subtle section background |
| `surface-container` / `soft-beige` | `#F4E9DF` | Secondary cards/containers |
| `surface-container-high` | `#EBE1D7` | Raised/selected surface |
| `on-surface` / `charcoal` | `#272522` | Body and heading text |
| `on-surface-variant` | `#494643` | Secondary text |
| `outline` | `#7A7672` | Control borders, icon strokes |
| `outline-variant` | `#E7E1DC` | Decorative hairlines only (see §6) |
| `success` / `on-success` | `#145128` / `#FFFFFF` | Positive status |
| `success-container` / `on-success-container` | `#E8F5E9` / `#00210A` | Success surface |
| `error` / `on-error` | `#BA1A1A` / `#FFFFFF` | Errors, destructive |

No warning/info tokens exist. Warning and info states in the designs reuse `secondary-container` (warning) and `primary-container`/`surface-container` (info). **Decision (ADR-012):** keep this — do not invent new semantic colours; use icon + text so status never relies on colour alone.

## 2. Typography

| Token | Family | Size / line-height | Weight | Letter-spacing | Mobile counterpart |
|---|---|---|---|---|---|
| `display-lg` | Playfair Display | 52 / 60 | 600 | −0.5 | `display-lg-mobile` 32 / 40, −0.25 |
| `headline-lg` | Playfair Display | 36 / 44 | 600 | −0.25 | `headline-lg-mobile` 28 / 36, −0.15 |
| `headline-md` | Playfair Display | 26 / 34 | 600 | 0 | — |
| `headline-sm` | Playfair Display | 20 / 28 | 600 | 0 | — |
| `title-lg` | Inter | 20 / 28 | 600 | 0 | — |
| `title-md` | Inter | 16 / 24 | 600 | 0 | — |
| `title-sm` | Inter | 14 / 20 | 600 | 0.1 | — |
| `body-lg` | Inter | 18 / 28 | 400 | 0 | — |
| `body-md` | Inter | 16 / 24 | 400 | 0 | — |
| `body-sm` | Inter | 14 / 20 | 400 | 0.1 | — |
| `label-lg` | Inter | 15 / 20 | 600 | 0.1 | — |
| `label-md` | Inter | 13 / 18 | 500 | 0.2 | — |
| `label-sm` | Inter | 12 / 16 | 500 | 0.25 | — |
| `devanagari-md` | Noto Sans Devanagari | 16 / 24 | 500 | 0 | — |
| `devanagari-sm` | Noto Sans Devanagari | 14 / 20 | 500 | 0 | — |

Implementation rules:
- Fonts are **self-hosted through `next/font`** (Playfair Display 500/600/700, Inter 400/500/600/700, Noto Sans Devanagari 400/500/600/700) — no runtime Google Fonts request (performance + privacy).
- Under `lang="mr"` / `lang="hi"`, body/label styles switch to Noto Sans Devanagari with a line-height floor of 1.5; Devanagari text is **never shrunk** to fit a control — controls grow instead.
- Sentence case for headings, labels and navigation; title case only for the brand name and proper nouns.

## 3. Layout, spacing, shape, elevation, motion

| Topic | Value |
|---|---|
| Desktop container | 12 columns, max-width **1240 px**, margins **32 px**, gutters **24 px** |
| Mobile | single column, reference width **390 px**, margins/gutters **16 px** |
| Spacing rhythm | 4 / 8 px. Tokens: `gutter-xs 4`, `gutter-sm 8`, `gutter-md 16`, `gutter-lg 24`, `gutter-xl 32`, `section-sm 40`, `section-lg 72` |
| **Correction** | The design system also lists `page-margin: 24px`. It contradicts its own layout text and every screen. **Not adopted**; use 32 desktop / 16 mobile (audit A-24). |
| Touch targets | ≥ 44 px (48 px for primary mobile controls and bottom-nav items) |
| Radii | `sm 6`, `DEFAULT 10`, `md 12` (inputs), `lg 16` (cards), `xl 24` (large cards), `full` (pills/badges/primary buttons) |
| Elevation | Tonal layering `surface → surface-container → surface-container-lowest` + 1 px hairline + `0 8px 24px rgba(39,37,34,0.06)`. **No** backdrop-blur, glass, neon or heavy shadows |
| Motion | State change 150 ms ease-out; surface enter 250 ms `cubic-bezier(0.2,0,0,1)`; exit 180 ms `cubic-bezier(0.3,0,1,1)`; no looping/decorative animation; honour `prefers-reduced-motion` (currently **absent** from all exports) |
| Test viewports | 1440, 1280, 768, 430, 390, 360 (768 has no design — it is derived, see audit §1) |

## 4. Implementation plan for tokens

1. **One source file:** `packages/ui/src/tokens/tokens.ts` (typed object mirroring the YAML above). The Tailwind theme and CSS variables are generated from it — never hand-copied.
2. **Token-parity test:** a Vitest test parses the design-system YAML block and fails if any colour, radius, spacing or type token differs from `tokens.ts`.
3. **Class names stay identical to the Stitch config** (`bg-surface`, `text-on-surface-variant`, `rounded-lg`, `p-gutter-md`, `text-headline-lg`, `font-devanagari`) so every Stitch screen can be read next to its React rebuild without translation.
4. **Lint guardrails** (from the design system's "Don't"): forbid generic Tailwind palette classes and arbitrary `#hex` values, forbid `backdrop-*`.
5. **Tailwind major version:** current registry stable is 4.x; tokens will be emitted as Tailwind v4 `@theme` variables (CSS-first). Confirmed in Milestone 1 with a compile test, because the Stitch config is v3-style JS.
6. **Dark mode:** not specified by the design system (the exports enable `darkMode:'class'` but define no dark tokens). **Out of scope for V1**; `color-scheme: light` is declared. Revisit after launch (OD-24).

## 5. Icons

The exports use the **Material Symbols Outlined** icon font (116 distinct icons, 738 uses) loaded from Google. Decision (ADR-011): keep the Material Symbols look for design fidelity but **self-host a subset** (only the glyphs in a typed allow-list) behind a single `<Icon name="…" />` component, with `aria-hidden` by default and an `aria-label` prop for meaningful icons. If the subset font proves heavy, the same component can switch to `lucide-react` SVGs per icon without touching screens.

## 6. Accessibility rules (WCAG 2.2 AA target)

Measured contrast of the token pairs:

| Pair | Ratio | Verdict |
|---|---|---|
| `on-primary` on `primary` | 10.9:1 | Pass |
| `on-surface` on `surface` | 14.6:1 | Pass |
| `on-surface-variant` on `surface` / `surface-container` | 9.0:1 / 7.8:1 | Pass |
| `gold-text` on `surface` / `gold-tint` | 6.2:1 / 5.7:1 | Pass |
| `on-secondary` (charcoal) on `secondary` (gold fill) | 4.9:1 | Pass |
| `success` on `success-container`; `error` on `surface` | 8.3:1; 6.2:1 | Pass |
| `outline` on `surface` | **4.31:1** | **Fails 4.5:1 for text** — never use for placeholder/helper text on ivory |
| `outline` on white | 4.50:1 | Pass (borderline) |
| `outline-variant` on `surface` | **1.24:1** | Decorative hairlines only; **fails the 3:1 rule for control borders** |
| `secondary` (gold) as text on `surface` | **3.0:1** | Large text / icons only; small text uses `gold-text` |

Rules that follow:
- **Control borders (input, select, textarea, checkbox, radio, switch track) use `outline`** (≥ 3:1). `outline-variant` is for card/section hairlines.
- Placeholder and helper text use `on-surface-variant`.
- Every control has a programmatic label (`<label for>` or `aria-label`); the audit found 147 of 433 without one.
- Visible focus ring on every interactive element (2 px `primary` outline + 2 px offset); never `outline: none` without a replacement.
- Icon-only buttons carry `aria-label`; status is communicated with icon + text, not colour alone.
- Minimum 44 px targets; 48 px bottom-nav and primary mobile controls.
- Respect `prefers-reduced-motion`; keep the OTP and wizard flows operable by keyboard alone.
- Marathi/Hindi: `lang` attribute per locale, no truncation of Devanagari labels, tested at +40 % text expansion.

## 7. Component inventory (to build in `packages/ui`)

**Primitives** — Button (primary, secondary/outline, tonal-gold, ghost, destructive, icon, with-icon; 44/48 px) · TextField (text, `tel` with +91 prefix, search, textarea with character counter) · Select (native) and Combobox (location pickers) · Checkbox · Radio and **RadioCard** (photo privacy, plan, payment method) · Switch · Chip / FilterChip (active-filter chips, clear-all) · Badge (status, numeric, dot) · Card (elevated, action, interactive, interactive-2) · Tabs · Accordion · Dialog · BottomSheet / Drawer · Toast and InlineAlert (error / success / info / warning) · ProgressBar and Stepper · **OtpInput** (6 boxes, paste, auto-advance) · Pagination · Skeleton · EmptyState · ErrorState · OfflineBanner · Avatar · Tooltip · Table (server-paginated, sortable) · DatePicker/DOB triple-select.

**Layout shells** — PublicHeader (+ LanguageSwitcher, mobile hamburger) · PublicFooter · MemberShell (desktop top-nav/side-nav, mobile header + 5-tab BottomTabBar: Home, Search, Interests, Messages, Profile) · WizardShell (progress, Save & Exit, autosave indicator, Previous/Continue) · AdminShell (sidebar, role-aware, breadcrumb, privacy-search) · SettingsShell (section nav / stacked mobile pages).

**Domain composites** — ProfileCard (grid/list, locked-photo state, unavailable state) · ProfileHeader · InfoRow/FieldGroup · PhotoGallery + Lightbox + LockedPhoto (server-blurred thumbnail) · PhotoPrivacyOption · InterestCard (received/sent, status badge, actions) · ConnectionCard · ConversationList · ChatBubble · Composer (text only) · ContactShareSheet (per-field, nothing pre-selected) · ReportDialog · BlockDialog · PlanCard + ComparisonTable · OrderSummary · PaymentStatusPanel (processing/success/failure/pending) · ReceiptView · NotificationItem + NotificationPreferenceMatrix · ActivityTimeline · ConsentCheckbox (never pre-checked) · CookieBanner/PreferencesModal · InstallPrompt · PermissionPrePrompt · StatCard · QueueCard · ReviewChecklist · AuditLogTable · PermissionMatrix · DataRequestStepper.

Each component ships with: states (default/hover/focus/disabled/error/loading), `mr` and `hi` rendering check, keyboard behaviour, and a preview entry in an internal `/_ui` gallery route (dev only).

## 8. Voice and copy rules (from the design system, plus project corrections)

- Respectful, warm, community-rooted, reassuring; verb-first actions ("Create free biodata", "Explore profiles", "View family details", "Install app").
- Terminology: **Biodata / Profile**, **Ancestral village (मूळ गाव)**, **Family background**, **Express interest**, **Mutual connection**.
- Forbidden: swipe, match, hot, "perfect match", compatibility percentages.
- **Project corrections:** do **not** use "Verified Member", "ID verified" or "verified profiles" until the verification policy exists (audit A-02); do not print unmeasured claims ("100 % community focused", "~2 MB") (A-14).
- Success stories / testimonials / couple photos: only real, consented content; all in-design text is placeholder.
- Sage Valmiki section: broader Indian literary heritage only; never presented as a Koli Mahadev origin claim.
