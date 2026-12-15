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
 */
const LOG = process.env.E2E_API_LOG;
const API = 'http://localhost:4000/api/v1';
const m = messages.en;

test.describe('against the real API', () => {
  test.skip(!LOG, 'set E2E_API_LOG to the API console log to run these');
  test.describe.configure({ mode: 'serial' });

  const newNumber = () => `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  const national = (mobile: string) => mobile.slice(3);

  /** The newest code the development API "sent" to this number. */
  async function codeSentTo(mobile: string): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const lines = readFileSync(LOG!, 'utf8')
        .split('\n')
        .filter((l) => l.includes(`[DEV SMS] to ${mobile}`));
      const last = lines.at(-1);
      const match = last?.match(/\b(\d{6})\b/);
      if (match) return match[1]!;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('no code was sent');
  }

  async function startOn(page: Page, path: 'register' | 'login', mobile: string) {
    await page.goto(`/en/${path}`);
    await page.getByLabel(m.auth.mobile.label).fill(national(mobile));
    await page.locator('form button[type=submit]').click();
    await page.waitForURL('**/en/verify');
    await expect(page.getByLabel(m.auth.verify.codeLabel)).toBeFocused();
  }

  async function enterCode(page: Page, code: string) {
    await page.getByLabel(m.auth.verify.codeLabel).fill(code);
    await page.getByRole('button', { name: m.auth.verify.submit, exact: true }).click();
  }

  async function cookies(context: BrowserContext) {
    return Object.fromEntries((await context.cookies()).map((c) => [c.name, c]));
  }

  const mobile = newNumber();
  let firstCodeUsedAt = 0;

  test('a new number: right code opens a signup session and moves to the eligibility step', async ({
    page,
    context,
  }) => {
    await startOn(page, 'register', mobile);
    await enterCode(page, await codeSentTo(mobile));
    firstCodeUsedAt = Date.now();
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
    await startOn(page, 'register', other);
    const code = await codeSentTo(other);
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
    // A new code for this number may only be asked for 30 seconds after the last one.
    await page.waitForTimeout(Math.max(0, firstCodeUsedAt + 31_000 - Date.now()));
    await startOn(page, 'login', mobile);
    await enterCode(page, await codeSentTo(mobile));
    await page.waitForURL(/\/en\/?$/);

    const jar = await cookies(context);
    expect(jar.km_session?.httpOnly).toBe(true);
    const me = await page.request.get(`${API}/me/session`);
    expect(me.status()).toBe(200);
  });
});
