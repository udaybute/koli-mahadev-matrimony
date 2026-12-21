import { type Page, type Route } from '@playwright/test';
import { expect, test } from './fixtures';
import { messages } from '@kmm/i18n';

/**
 * The welcome-back page (where a login ends) and the session-aware header, against a MOCKED API.
 * Real cookies and the whole login are checked in journeys.spec.ts.
 */

const LOCALES = ['en', 'mr', 'hi'] as const;
const API = 'http://localhost:4000/api/v1';
const ME = `${API}/me/session`;
const LOGOUT = `${API}/auth/logout`;

const cors = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'content-type,x-csrf-token',
};
const json = (status: number, body: object) => (r: Route) =>
  r.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, json: body });
const fail = (status: number, code: string) =>
  json(status, { error: { code, message: 'x', requestId: 'req-1' } });
const loggedIn = json(200, {
  data: { account: { id: 'u1', status: 'ACTIVE', locale: 'en' }, csrfToken: 'csrf-1' },
});
const loggedOut = json(200, { data: { loggedOut: true } });

async function mock(page: Page, url: string, answer: (route: Route) => Promise<void> | void) {
  const seen = { count: 0 };
  await page.route(url, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: cors });
    }
    seen.count += 1;
    return answer(route);
  });
  return seen;
}

const header = (page: Page) => page.locator('header');
const main = (page: Page) => page.locator('main');

for (const locale of LOCALES) {
  const t = messages[locale];
  test.describe(`account page and header (${locale})`, () => {
    test('a logged-in member sees the welcome-back page and can log out', async ({ page }) => {
      await mock(page, ME, loggedIn);
      const out = await mock(page, LOGOUT, loggedOut);
      await page.goto(`/${locale}/account`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.auth.account.title);
      await expect(page.getByText(t.auth.account.body)).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await main(page).getByRole('button', { name: t.auth.ready.logout }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
      expect(out.count).toBe(1);
    });

    test('a visitor is sent to the login page', async ({ page }) => {
      await page.goto(`/${locale}/account`); // the default answer is "nobody"
      await page.waitForURL(`**/${locale}/login`);
    });

    test('the header offers Log in and Create profile to a visitor', async ({ page }) => {
      await page.goto(`/${locale}`);
      const nav = header(page).getByRole('navigation', { name: t.nav.account });
      await expect(nav.getByRole('link', { name: t.nav.login })).toBeVisible();
      await expect(nav.getByRole('link', { name: t.nav.register })).toBeVisible();
      await expect(nav.getByRole('button')).toHaveCount(0);
      await nav.getByRole('link', { name: t.nav.login }).click();
      await page.waitForURL(`**/${locale}/login`);
    });

    test('the header offers My account and Log out to a member, and Log out works', async ({
      page,
    }) => {
      await mock(page, ME, loggedIn);
      const out = await mock(page, LOGOUT, loggedOut);
      await page.goto(`/${locale}`);
      const nav = header(page).getByRole('navigation', { name: t.nav.account });
      await expect(nav.getByRole('link', { name: t.nav.login })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: t.nav.myAccount })).toHaveAttribute(
        'href',
        `/${locale}/account`,
      );

      // After logging out, the same header must not keep offering a session that has ended.
      await mock(page, ME, fail(401, 'UNAUTHENTICATED'));
      await nav.getByRole('button', { name: t.nav.logout }).click();
      await expect(nav.getByRole('link', { name: t.nav.login })).toBeVisible();
      await expect(nav.getByRole('button')).toHaveCount(0);
      expect(out.count).toBe(1);
    });

    test('the header notices a login that happened on another page', async ({ page }) => {
      const state = { in: false };
      await mock(page, ME, (route) =>
        state.in ? loggedIn(route) : fail(401, 'UNAUTHENTICATED')(route),
      );
      await page.goto(`/${locale}/register`);
      const nav = header(page).getByRole('navigation', { name: t.nav.account });
      await expect(nav.getByRole('link', { name: t.nav.login })).toBeVisible();

      state.in = true; // the person logs in, then moves to another page without a full reload
      await nav.getByRole('link', { name: t.nav.login }).click();
      await page.waitForURL(`**/${locale}/login`);
      await expect(nav.getByRole('link', { name: t.nav.myAccount })).toBeVisible();
      await expect(nav.getByRole('link', { name: t.nav.login })).toHaveCount(0);
    });
  });
}

test('while the header does not know yet, it shows no links at all', async ({ page }) => {
  await mock(page, ME, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await loggedIn(route);
  });
  await page.goto('/en');
  const nav = header(page).getByRole('navigation', { name: messages.en.nav.account });
  await expect(nav).toHaveCount(0);
  await expect(nav.getByRole('link', { name: messages.en.nav.myAccount })).toBeVisible();
  await expect(header(page).getByRole('link', { name: messages.en.nav.login })).toHaveCount(0);
});

test('the header fits at 320 px in Hindi, with and without a login', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const answer of [loggedIn, fail(401, 'UNAUTHENTICATED')]) {
    await mock(page, ME, answer);
    await page.goto('/hi');
    await expect(
      header(page).getByRole('navigation', { name: messages.hi.nav.account }),
    ).toBeVisible();
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(wide).toBe(false);
  }
});
