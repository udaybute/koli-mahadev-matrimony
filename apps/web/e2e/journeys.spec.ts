import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { messages } from '@kmm/i18n';

/**
 * OPT-IN. Whole journeys, in each language, against the REAL API, database and Redis, with
 * nothing mocked: a new member from the register screen to a logged-in header and a logout, then
 * the same member logging in again, then what happens when a session ends. Like real-api.spec.ts
 * it needs E2E_API_LOG (the API's console log, where a development API "sends" the code) and a
 * development API. It does not prove SMS delivery or a production CAPTCHA.
 *
 *   E2E_API_LOG=/tmp/api.log pnpm --filter @kmm/web exec playwright test e2e/journeys.spec.ts
 *
 * REQUEST BUDGET. 7 code requests per browser project (a signup and a login in each of the three
 * languages, and one more login for the two-tab test), 14 for both, against the API's real limit of 20 per IP per hour. Redis keeps those
 * counters for an hour, so run this on an API pointed at a fresh Redis database number
 * (REDIS_URL=redis://localhost:6379/<N>), one project at a time, or after waiting an hour.
 * Never flush Redis or raise a limit for this.
 */
const LOG = process.env.E2E_API_LOG;
const API = 'http://localhost:4000/api/v1';
const LOCALES = ['en', 'mr', 'hi'] as const;
type Locale = (typeof LOCALES)[number];

test.describe('journeys against the real API', () => {
  test.skip(!LOG, 'set E2E_API_LOG to the API console log to run these');
  test.describe.configure({ mode: 'serial' });

  const newNumber = () => `+919${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  const sentLines = (mobile: string) =>
    readFileSync(LOG!, 'utf8')
      .split('\n')
      .filter((l) => l.includes(`[DEV SMS] to ${mobile}`));

  async function codeSentTo(mobile: string, before: number): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const match = sentLines(mobile)[before]?.match(/\b(\d{6})\b/);
      if (match) return match[1]!;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`The API logged no new code for ${mobile} (is E2E_API_LOG the API's log?).`);
  }

  /** Asks for a code on the register or login screen and returns it once the code screen is up. */
  async function requestCode(
    page: Page,
    locale: Locale,
    path: 'register' | 'login',
    mobile: string,
  ) {
    const t = messages[locale].auth;
    const before = sentLines(mobile).length;
    await page.goto(`/${locale}/${path}`);
    await page.getByLabel(t.mobile.label).fill(mobile.slice(3));
    await page.locator('form button[type=submit]').click();
    try {
      await page.waitForURL(`**/${locale}/verify`, { timeout: 15_000 });
    } catch (error) {
      const shown = await page
        .locator('form')
        .getByRole('alert')
        .first()
        .innerText()
        .catch(() => '');
      throw new Error(
        `The API refused the code request${shown ? `: "${shown}"` : ''}. Counters from an earlier ` +
          'run last an hour: use an unused Redis database number (see the note at the top).',
        { cause: error },
      );
    }
    return { code: await codeSentTo(mobile, before), sentAt: Date.now() };
  }

  async function enterCode(page: Page, locale: Locale, code: string) {
    const t = messages[locale].auth.verify;
    await page.getByLabel(t.codeLabel).fill(code);
    await page.getByRole('button', { name: t.submit, exact: true }).click();
  }

  const cookies = async (context: BrowserContext) =>
    Object.fromEntries((await context.cookies()).map((c) => [c.name, c]));
  const nav = (page: Page, locale: Locale) =>
    page.locator('header').getByRole('navigation', { name: messages[locale].nav.account });

  /** Numbers and send times, kept from the new-member journey for the returning-member one. */
  const members = new Map<Locale, { mobile: string; sentAt: number }>();

  for (const locale of LOCALES) {
    const m = messages[locale];

    test(`new member (${locale}): register, eligibility, consent, account ready, logout`, async ({
      page,
      context,
    }) => {
      const mobile = newNumber();
      await expect(page.locator('html'))
        .toHaveAttribute('lang', locale)
        .catch(() => undefined);
      const { code, sentAt } = await requestCode(page, locale, 'register', mobile);
      members.set(locale, { mobile, sentAt });
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await enterCode(page, locale, code);

      // Eligibility: both declarations.
      await page.waitForURL(`**/${locale}/register/eligibility`);
      const e = m.auth.eligibility;
      await page
        .getByRole('group', { name: e.age.legend })
        .getByText(e.yes, { exact: true })
        .click();
      await page
        .getByRole('group', { name: e.community.legend })
        .getByText(e.yes, { exact: true })
        .click();
      await page.getByRole('button', { name: e.submit, exact: true }).click();

      // Consent: who it is for, both boxes.
      await page.waitForURL(`**/${locale}/register/consent`);
      const k = m.auth.consent;
      await expect(page.getByRole('checkbox')).toHaveCount(2);
      await page.getByText(k.createdFor.SELF, { exact: true }).click();
      await page.getByRole('checkbox').first().check();
      await page.getByRole('checkbox').nth(1).check();
      await page.getByRole('button', { name: k.submit, exact: true }).click();

      // Account ready, with the member's own session.
      await page.waitForURL(`**/${locale}/register/complete`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.auth.ready.title);
      expect((await cookies(context)).km_session?.httpOnly).toBe(true);
      await expect(nav(page, locale).getByRole('link', { name: m.nav.myAccount })).toBeVisible();

      // Log out from the header: the header and the server agree.
      await nav(page, locale).getByRole('button', { name: m.nav.logout }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
      await expect(nav(page, locale).getByRole('link', { name: m.nav.login })).toBeVisible();
      expect((await cookies(context)).km_session).toBeUndefined();
      expect((await page.request.get(`${API}/me/session`)).status()).toBe(401);
    });
  }

  for (const locale of LOCALES) {
    const m = messages[locale];

    test(`returning member (${locale}): log in, welcome back, log out`, async ({
      page,
      context,
    }) => {
      test.setTimeout(90_000);
      const member = members.get(locale);
      test.skip(!member, 'needs the new-member journey above to have created the account');
      // A new code for a number may only be asked for 30 s after the last one was sent.
      await page.waitForTimeout(Math.max(0, member!.sentAt + 31_000 - Date.now()));
      const { code, sentAt } = await requestCode(page, locale, 'login', member!.mobile);
      members.set(locale, { mobile: member!.mobile, sentAt }); // the cooldown restarts here
      await enterCode(page, locale, code);

      await page.waitForURL(`**/${locale}/account`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.auth.account.title);
      expect((await cookies(context)).km_session?.httpOnly).toBe(true);
      await expect(nav(page, locale).getByRole('link', { name: m.nav.myAccount })).toBeVisible();

      await page.locator('main').getByRole('button', { name: m.auth.ready.logout }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
      expect((await cookies(context)).km_session).toBeUndefined();
      await expect(nav(page, locale).getByRole('link', { name: m.nav.login })).toBeVisible();
    });
  }

  test('a visitor cannot open the member pages, in any language', async ({ page }) => {
    for (const locale of LOCALES) {
      for (const path of ['account', 'register/complete']) {
        await page.goto(`/${locale}/${path}`);
        await page.waitForURL(`**/${locale}/login`);
      }
    }
  });

  test('a session that ends elsewhere ends here too, on the next page', async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const member = members.get('en');
    test.skip(!member, 'needs the new-member journey above to have created the account');
    await page.waitForTimeout(Math.max(0, member!.sentAt + 31_000 - Date.now()));
    const { code } = await requestCode(page, 'en', 'login', member!.mobile);
    await enterCode(page, 'en', code);
    await page.waitForURL('**/en/account');

    // The same login in a second tab; one tab logs out for real.
    const other = await context.newPage();
    await other.goto('/en/account');
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(
      messages.en.auth.account.title,
    );
    await page.locator('main').getByRole('button', { name: messages.en.auth.ready.logout }).click();
    await page.waitForURL(/\/en\/?$/);

    // The other tab still shows the old page until it asks again; reloading finds out.
    await other.reload();
    await other.waitForURL('**/en/login');
    await expect(nav(other, 'en').getByRole('link', { name: messages.en.nav.login })).toBeVisible();
  });
});
