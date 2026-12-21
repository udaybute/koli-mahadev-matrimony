# Milestone M2 report: authentication and signup

Status: complete, pending the owner's review of Step 7 and the demo-login change.

## 1. What M2 delivers
A person can register with a mobile number and a one-time code, confirm they are an adult Koli Mahadev member, accept the Terms and Privacy, and get an account with a first login session. A returning member can log in with a code and log out. It works in Marathi (default), English and Hindi, on desktop and mobile widths.

## 2. Backend (steps 1 to 5c)
OTP request and verify, with anti-enumeration; the signup session; eligibility; consent versions; atomic account creation with an idempotency key; opaque server-side sessions with CSRF protection; session list and revoke; append-only audit; rate limits in Redis. Contracts are in `api-contracts.md` §4.2 and §6; controls are in `security-privacy.md` §4; decisions are ADR-022 to ADR-027 in `decision-log.md`.

## 3. Frontend (steps 6a to 6f) and Step 7
| Step | Screen or piece | Commit |
|---|---|---|
| 6a | Shared web foundations (typed API client, session helper) | `0442f22` |
| 6b | Register and login: mobile number entry | `317eb65` |
| 6c | Code verification | `7ef2dc4` |
| 6d | Signup eligibility | `037b6aa` |
| 6e | Terms and Privacy consent, account creation | see `git log` |
| 6f | Account ready, logout | `6fe3ce4` |
| 7 | Welcome-back page `/account`, session-aware header, journey tests | pending |
| extra | Development demo login (`DEMO_OTP_CODE`) | pending |

Routes: `/register`, `/login`, `/verify`, `/register/eligibility`, `/register/consent`, `/register/complete`, `/account` (each under `/{locale}`).

## 4. Test results (latest runs)
| Suite | Result |
|---|---|
| API unit and integration | 265 passed |
| Web unit | 86 passed |
| Validation / api-client / ui / i18n | 48 / 13 / 5 / 1 passed |
| Architecture check | no violations (207 modules) |
| Mocked browser suite (desktop and mobile) | 562 passed, 8 failed, then fixed; only the affected spec was re-run afterwards (106 passed) |
| Real-API browser: existing suite | 16 passed |
| Real-API browser: journeys (en, mr, hi) | 16 passed |

Mocked and real-API results are reported separately on purpose. The real-API suites need a development API with the console SMS log, and each needs a fresh Redis database number because they share the limit of 20 code requests per IP per hour.

## 5. Security and privacy position
- No OTP, mobile number, token or full IP appears in logs or audit rows.
- Sessions are opaque, stored only as a hash, revocable, and sent in an HttpOnly cookie.
- The browser keeps no session token; the CSRF token is held in memory.
- Development-only controls (`console` SMS, no-op bot challenge, `DEMO_OTP_CODE`) make the API refuse to start in production.
- Limits were never raised or disabled to make a test pass.

## 6. Known limits and open items
1. **Launch blockers:** a real SMS provider and DLT template (OD-01, OD-29); a real bot challenge (only a no-op exists).
2. **Legal:** the consent texts are placeholders; counsel must review them and a "version 2" with real hashes must be published. `/terms` and `/privacy` pages do not exist, so the consent links open a 404 page. Re-registration policy for deleted numbers is undecided.
3. **Copy:** Marathi and Hindi text, and the eligibility wording, are plain-language drafts that need native-speaker and legal review. The age question assumes the person registering is the profile subject, but "created for" is chosen on the next screen; the wording may need to change.
4. **Not built:** fresh-OTP step-up for sensitive actions; profile creation (the "Create my profile" button is disabled); a fuller member area.
5. **Deferred by the owner:** scheduling `purgeEnded()`; audit tamper-evidence chain; GeoIP for approximate location; CSP (M16).
6. **Testing gaps:** no automated accessibility scan and no screenshot review yet; accessibility is checked by role and name lookups, keyboard order and focus, and 320 px width in Hindi.
7. The header adds one `GET /me/session` call per page view; a visitor's 401 shows as a console line.

## 7. How to run the checks
```bash
pnpm exec prettier --check .
pnpm turbo run build typecheck lint test --env-mode=loose
pnpm run check:arch
cd apps/web && pnpm exec playwright test --reporter=dot
# real API (opt-in; fresh Redis database number each time):
E2E_API_LOG=<api log file> pnpm exec playwright test e2e/real-api.spec.ts
E2E_API_LOG=<api log file> pnpm exec playwright test e2e/journeys.spec.ts
```
Local demo: set `DEMO_OTP_CODE=123456` in the API `.env`, register with 9999900001 and enter 123456.

## 8. Decisions needed from the owner
- Wording of the age question (see 6.3).
- Whether `/terms` and `/privacy` get placeholder pages before the content milestone.
- Whether M3 starts with profile creation or with the legal pages.