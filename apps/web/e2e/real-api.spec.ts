import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { messages } from '@kmm/i18n';

/**
 * OPT-IN. The real screens against the REAL API, database and Redis, with nothing mocked.
 * It does not prove SMS delivery (the API prints the code to its console in development) or a
 * production CAPTCHA. Nothing runs unless E2E_API_LOG points at the file the API's console output
 * goes to, because that is where a development API "sends" the code.
 *
 *   # terminal 1: API (development env, OTP_MIN_RESPONSE_MS=0), output saved to a file
 *   node apps/api/dist/main.js 2>&1 | tee /tmp/api.log
 *   # terminal 2: web (production build) and this spec
 *   E2E_API_LOG=/tmp/api.log pnpm --filter @kmm/web exec playwright test e2e/real-api.spec.ts
 *
 * REQUEST BUDGET. The real API's own limits stay on (20 code requests per IP per hour, 10 per
 * browser per hour), and this suite asks for 8 codes per browser project, 16 for both. Redis
 * keeps those counters for an hour, so a second full run inside the hour is refused (429) and
 * this spec says so. Run one project at a time (`--project=desktop`), wait an hour, or point the
 * API at a fresh, unused Redis database number (REDIS_URL=redis://localhost:6379/<N>). Never
 * flush Redis or raise the limits for this.
 */
const LOG = process.env.E2E_API_LOG;
const API = 'http://localhost:4000/api/v1';
const m = messages.en;

test.describe('against the real API', () => {
  test.skip(!LOG, 'set E2E_API_LOG to the API console log to run these');
  test.describe.configure({ mode: 'serial' });

  const newNumber = () => `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  const national = (mobile: string) => mobile.slice(3);

  const sentLines = (mobile: string) =>
    readFileSync(LOG!, 'utf8')
      .split('\n')
      .filter((l) => l.includes(`[DEV SMS] to ${mobile}`));

  /**
   * The code from the first line the development API logged for this number after `before`
   * lines. Asking for a NEW line means a request that was answered with "a code was just sent"
   * (cooldown) can never hand back an old, already-used code by mistake.
   */
  async function codeSentTo(mobile: string, before = 0): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const line = sentLines(mobile)[before];
      const match = line?.match(/\b(\d{6})\b/);
      if (match) return match[1]!;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(
      `The API logged no new code for ${mobile}. Is E2E_API_LOG the log of the API on port 4000 ` +
        '(check with `ss -ltnp | grep :4000`), and is the number still in its 30 s resend cooldown?',
    );
  }

  /**
   * Asks for a code on the register or login screen and returns it once the code screen is up.
   * If the API refuses (usually the per-IP limit of 20 requests an hour, left over from an
   * earlier run), fails at once with that message instead of timing out 30 s later.
   */
  async function startOn(page: Page, path: 'register' | 'login', mobile: string): Promise<string> {
    const before = sentLines(mobile).length;
    await page.goto(`/en/${path}`);
    await page.getByLabel(m.auth.mobile.label).fill(national(mobile));
    await page.locator('form button[type=submit]').click();
    try {
      await page.waitForURL('**/en/verify', { timeout: 15_000 });
    } catch (error) {
      const shown = await page
        .locator('form')
        .getByRole('alert')
        .first()
        .innerText()
        .catch(() => '');
      if (shown) {
        throw new Error(
          `The API refused the code request: "${shown}". Counters from an earlier run last an ` +
            'hour: run one project at a time, wait, or use an unused Redis database number ' +
            '(see the note at the top of this file).',
          { cause: error },
        );
      }
      throw error;
    }
    await expect(page.getByLabel(m.auth.verify.codeLabel)).toBeFocused();
    return codeSentTo(mobile, before);
  }

  async function enterCode(page: Page, code: string) {
    await page.getByLabel(m.auth.verify.codeLabel).fill(code);
    await page.getByRole('button', { name: m.auth.verify.submit, exact: true }).click();
  }

  async function cookies(context: BrowserContext) {
    return Object.fromEntries((await context.cookies()).map((c) => [c.name, c]));
  }

  /** Verifies a brand-new number for signup and lands on the eligibility screen. */
  async function toEligibility(page: Page): Promise<string> {
    const number = newNumber();
    await enterCode(page, await startOn(page, 'register', number));
    await page.waitForURL('**/en/register/eligibility');
    return number;
  }

  async function answer(page: Page, age: 'yes' | 'no', community: 'yes' | 'no') {
    const e = m.auth.eligibility;
    await page
      .getByRole('group', { name: e.age.legend })
      .getByText(e[age], { exact: true })
      .click();
    await page
      .getByRole('group', { name: e.community.legend })
      .getByText(e[community], { exact: true })
      .click();
    await page.getByRole('button', { name: e.submit, exact: true }).click();
  }

  /** On the consent screen: who it is for, both boxes, Create account. */
  async function createAccount(page: Page, who: 'SELF') {
    const k = m.auth.consent;
    await expect(page.getByRole('checkbox')).toHaveCount(2); // the real consent list has loaded
    await page.getByText(k.createdFor[who], { exact: true }).click();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('checkbox').nth(1).check();
    await page.getByRole('button', { name: k.submit, exact: true }).click();
  }

  /** The last signup call. Only works if eligibility was recorded and the signup session lives. */
  function completeSignup(page: Page) {
    return page.request
      .get(`${API}/legal/consents/current`)
      .then(
        (r) =>
          r.json() as Promise<{
            data: { consents: { id: string; locale: string; type: string }[] };
          }>,
      )
      .then((c) =>
        page.request.post(`${API}/auth/signup/complete`, {
          headers: { 'Idempotency-Key': randomUUID() },
          data: {
            createdFor: 'SELF',
            locale: 'en',
            consents: c.data.consents
              .filter((x) => x.locale === 'en' && ['TERMS', 'PRIVACY'].includes(x.type))
              .map((x) => ({ consentVersionId: x.id })),
          },
        }),
      );
  }

  const mobile = newNumber();
  /** When the first code for `mobile` was sent: the API's 30 s resend cooldown starts there. */
  let firstCodeSentAt = 0;

  test('a new number: right code opens a signup session and moves to the eligibility step', async ({
    page,
    context,
  }) => {
    const code = await startOn(page, 'register', mobile);
    firstCodeSentAt = Date.now();
    await enterCode(page, code);
    await page.waitForURL('**/en/register/eligibility');

    const jar = await cookies(context);
    expect(jar.kmm_signup?.httpOnly).toBe(true);
    expect(jar.km_session).toBeUndefined(); // no account yet, so no login session
    expect(await page.evaluate(() => sessionStorage.getItem('kmm.auth.pending-otp'))).toBeNull();

    // Finish signup through the API so the next test has an account to log in to.
    const eligibility = await page.request.post(`${API}/auth/signup/eligibility`, {
      data: { isAdult: true, isKoliMahadevMember: true },
    });
    expect(eligibility.status()).toBe(200);
    const consents = (await (await page.request.get(`${API}/legal/consents/current`)).json()) as {
      data: { consents: { id: string; locale: string; type: string }[] };
    };
    const complete = await page.request.post(`${API}/auth/signup/complete`, {
      headers: { 'Idempotency-Key': randomUUID() },
      data: {
        createdFor: 'SELF',
        locale: 'en',
        // Terms and Privacy are sent explicitly; the two declarations were answered above.
        consents: consents.data.consents
          .filter((c) => c.locale === 'en' && ['TERMS', 'PRIVACY'].includes(c.type))
          .map((c) => ({ consentVersionId: c.id })),
      },
    });
    expect(complete.status()).toBe(201);
  });

  test('a wrong code is refused with the tries left, and a typed code that is right still works', async ({
    page,
  }) => {
    const other = newNumber();
    const code = await startOn(page, 'register', other);
    const wrong = code.slice(0, 5) + String((Number(code[5]) + 1) % 10);

    await enterCode(page, wrong);
    const alert = page.locator('form').getByRole('alert');
    await expect(alert).toContainText(m.errors.OTP_INVALID);
    await expect(alert).toContainText('4');
    await expect(page.getByLabel(m.auth.verify.codeLabel)).toHaveValue('');

    await enterCode(page, code);
    await page.waitForURL('**/en/register/eligibility');
  });

  test('resend straight away is answered with the real cooldown and reported calmly', async ({
    page,
  }) => {
    const other = newNumber();
    await startOn(page, 'register', other);
    // Pretend the 30 seconds are over on the page; the server still enforces them.
    await page.evaluate(() => {
      const k = 'kmm.auth.pending-otp';
      const v = JSON.parse(sessionStorage.getItem(k)!) as Record<string, number>;
      sessionStorage.setItem(k, JSON.stringify({ ...v, resendAvailableAt: Date.now() - 1000 }));
    });
    await page.reload();
    await page.getByRole('button', { name: m.auth.verify.resend, exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(m.auth.verify.alreadySent);
    await expect(page.locator('form').getByRole('alert')).toBeHidden();
  });

  test('the same number, now with an account: the code opens a login session', async ({
    page,
    context,
  }) => {
    // A new code for this number may only be asked for 30 seconds after the last one was sent,
    // whatever the purpose. That wait is part of this test, so the test's time limit allows for
    // it (the default 30 s would be used up by the wait alone on a fast machine).
    test.setTimeout(90_000);
    await page.waitForTimeout(Math.max(0, firstCodeSentAt + 31_000 - Date.now()));
    await enterCode(page, await startOn(page, 'login', mobile));
    await page.waitForURL('**/en/account');

    const jar = await cookies(context);
    expect(jar.km_session?.httpOnly).toBe(true);
    const me = await page.request.get(`${API}/me/session`);
    expect(me.status()).toBe(200);
  });

  test('eligibility Yes to both, then the consent screen: a real account and a real login session', async ({
    page,
    context,
  }) => {
    await toEligibility(page);
    await answer(page, 'yes', 'yes');
    await page.waitForURL('**/en/register/consent'); // the server recorded the two Yes answers
    await createAccount(page, 'SELF');
    await page.waitForURL('**/en/register/complete');

    const jar = await cookies(context);
    expect(jar.km_session?.httpOnly).toBe(true); // the login session the API opened
    expect(jar.kmm_signup).toBeUndefined(); // the signup session is spent
    expect((await page.request.get(`${API}/me/session`)).status()).toBe(200);

    // The account-ready screen shows for this real session, and Log out really ends it.
    const ready = messages.en.auth.ready;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ready.title);
    await page.locator('main').getByRole('button', { name: ready.logout }).click();
    await page.waitForURL(/\/en\/?$/);
    expect((await cookies(context)).km_session).toBeUndefined();
    expect((await page.request.get(`${API}/me/session`)).status()).toBe(401);
  });

  test('the account-ready page is not for visitors: no login session means the login page', async ({
    page,
  }) => {
    await page.goto('/en/register/complete');
    await page.waitForURL('**/en/login');
  });

  test('eligibility, a No: the signup ends for real, the cookie goes and nothing can be completed', async ({
    page,
    context,
  }) => {
    await toEligibility(page);
    expect((await cookies(context)).kmm_signup).toBeDefined();
    await answer(page, 'yes', 'no');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      m.auth.eligibility.ended.title,
    );
    expect((await cookies(context)).kmm_signup).toBeUndefined(); // cleared by the API's response
    expect((await completeSignup(page)).status()).toBe(401); // no session, so no account
  });

  test('refusals on the way: eligibility missing, then no signup session (eligibility and consent screens)', async ({
    page,
    context,
  }) => {
    const e = m.auth.eligibility;
    const k = m.auth.consent;
    await toEligibility(page);

    // 1. Straight to the consent screen without answering the eligibility questions.
    await page.goto('/en/register/consent');
    await createAccount(page, 'SELF');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(k.eligibilityRequired.title);
    await page.getByRole('link', { name: k.eligibilityRequired.cta }).click();
    await page.waitForURL('**/en/register/eligibility');

    // 2. The signup session is gone (expired, or never there): both screens say to start again.
    await context.clearCookies();
    await answer(page, 'yes', 'yes');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(e.sessionEnded.title);
    await page.goto('/en/register/consent');
    await createAccount(page, 'SELF');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(e.sessionEnded.title);
  });
});
