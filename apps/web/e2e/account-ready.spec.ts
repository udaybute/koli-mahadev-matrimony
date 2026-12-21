import { type Page, type Route } from '@playwright/test';
import { expect, test } from './fixtures';
import { messages } from '@kmm/i18n';

/**
 * The account-ready screen against a MOCKED API (page.route): who may see it, what it shows, and
 * what logging out does with each answer. The real cookies are checked in real-api.spec.ts.
 */

const LOCALES = ['en', 'mr', 'hi'] as const;
const API = 'http://localhost:4000/api/v1';
const ME = `${API}/me/session`;
const LOGOUT = `${API}/auth/logout`;

const cors = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'content-type,x-csrf-token',
  'access-control-expose-headers': 'Retry-After',
};
const json = (status: number, body: object) => (r: Route) =>
  r.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, json: body });
const fail = (status: number, code: string) =>
  json(status, { error: { code, message: 'x', requestId: 'req-1' } });
const loggedIn = (csrf = 'csrf-1') =>
  json(200, { data: { account: { id: 'u1', status: 'ACTIVE', locale: 'en' }, csrfToken: csrf } });

interface Seen {
  count: number;
  tokens: (string | undefined)[];
}
async function mock(
  page: Page,
  url: string,
  answer: (route: Route, n: number) => Promise<void> | void,
): Promise<Seen> {
  const seen: Seen = { count: 0, tokens: [] };
  await page.route(url, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    seen.count += 1;
    seen.tokens.push(req.headers()['x-csrf-token']);
    return answer(route, seen.count);
  });
  return seen;
}

const scope = (page: Page) => page.locator('main');
const alertOf = (page: Page) => scope(page).locator('p[role="alert"]');

for (const locale of LOCALES) {
  const m = messages[locale].auth.ready;
  test.describe(`account ready (${locale})`, () => {
    test('a logged-in member sees the next steps, and the way home', async ({ page }) => {
      const me = await mock(page, ME, loggedIn());
      await page.goto(`/${locale}/register/complete`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.title);
      await expect(page.getByText(m.body)).toBeVisible();
      const steps = page.getByRole('list', { name: m.stepsLabel }).getByRole('listitem');
      await expect(steps).toHaveCount(3);
      await expect(steps.nth(0)).toContainText(m.steps.account.status);
      await expect(steps.nth(1)).toContainText(m.steps.profile.status);
      await expect(steps.nth(2)).toContainText(m.steps.matches.status);
      // Profile creation does not exist yet: the button says so instead of going nowhere.
      const create = page.getByRole('button', { name: m.createProfile });
      await expect(create).toBeDisabled();
      await expect(create).toHaveAccessibleDescription(m.createProfileSoon);
      expect(me.count).toBeGreaterThanOrEqual(1); // the page asks (the header asks too)
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

      await page.getByRole('link', { name: m.later }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
    });

    test('nobody logged in is sent to the login page', async ({ page }) => {
      await mock(page, ME, fail(401, 'UNAUTHENTICATED'));
      await page.goto(`/${locale}/register/complete`);
      await page.waitForURL(`**/${locale}/login`);
    });

    test('an ended login session is sent to the login page too', async ({ page }) => {
      await mock(page, ME, fail(401, 'SESSION_EXPIRED'));
      await page.goto(`/${locale}/register/complete`);
      await page.waitForURL(`**/${locale}/login`);
    });

    test('if the session cannot be checked, it says so and can try again', async ({ page }) => {
      const up = { value: false }; // the API is down until the person has pressed Try again
      await mock(page, ME, (route) =>
        up.value ? loggedIn()(route) : fail(503, 'SERVICE_UNAVAILABLE')(route),
      );
      await page.goto(`/${locale}/register/complete`);
      await expect(alertOf(page)).toHaveText(m.loadFailed.body);
      await expect(page).toHaveURL(new RegExp(`/${locale}/register/complete`));
      up.value = true;
      await scope(page).getByRole('button', { name: m.loadFailed.retry }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.title);
    });

    test('logging out sends the CSRF token and returns to the home page', async ({ page }) => {
      await mock(page, ME, loggedIn('tok-9'));
      const out = await mock(page, LOGOUT, json(200, { data: { loggedOut: true } }));
      await page.goto(`/${locale}/register/complete`);
      await scope(page).getByRole('button', { name: m.logout }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
      expect(out.count).toBe(1);
      expect(out.tokens[0]).toBe('tok-9');
    });

    test('a session that already ended counts as logged out', async ({ page }) => {
      await mock(page, ME, loggedIn());
      await mock(page, LOGOUT, fail(401, 'SESSION_EXPIRED'));
      await page.goto(`/${locale}/register/complete`);
      await scope(page).getByRole('button', { name: m.logout }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
    });

    test('a stale CSRF token is refreshed and logout is tried once more', async ({ page }) => {
      const ref: { out?: Seen } = {};
      // Until the first logout has been refused, the API hands out the old token; then a new one.
      await mock(page, ME, (route) => loggedIn((ref.out?.count ?? 0) === 0 ? 'old' : 'new')(route));
      const out = (ref.out = await mock(page, LOGOUT, (route, n) =>
        n === 1 ? fail(403, 'CSRF_FAILED')(route) : json(200, { data: { loggedOut: true } })(route),
      ));
      await page.goto(`/${locale}/register/complete`);
      await scope(page).getByRole('button', { name: m.logout }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
      expect(out.tokens).toEqual(['old', 'new']);
    });

    test('a failed logout keeps the person here, says why, and can be tried again', async ({
      page,
    }) => {
      await mock(page, ME, loggedIn());
      const out = await mock(page, LOGOUT, (route, n) =>
        n === 1
          ? fail(503, 'SERVICE_UNAVAILABLE')(route)
          : json(200, { data: { loggedOut: true } })(route),
      );
      await page.goto(`/${locale}/register/complete`);
      await scope(page).getByRole('button', { name: m.logout }).click();
      await expect(alertOf(page)).toHaveText(messages[locale].errors.SERVICE_UNAVAILABLE);
      await expect(scope(page).getByRole('button', { name: m.logout })).toBeEnabled();
      await scope(page).getByRole('button', { name: m.logout }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
      expect(out.count).toBe(2);
    });

    test('logging out cannot be sent twice at once, and stays locked while leaving', async ({
      page,
    }) => {
      await mock(page, ME, loggedIn());
      const out = await mock(page, LOGOUT, json(200, { data: { loggedOut: true } }));
      // Client-side navigation asks for the page with a ?_rsc= query, so allow one.
      await page.route(new RegExp(`/${locale}/?(\\?.*)?$`), async (route) => {
        await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });
      await page.goto(`/${locale}/register/complete`);
      await scope(page)
        .getByRole('button', { name: m.logout })
        .evaluate((el) => {
          (el as HTMLButtonElement).click();
          (el as HTMLButtonElement).click();
        });
      await expect(scope(page).getByRole('button', { name: m.loggingOut })).toBeDisabled();
      await expect.poll(() => out.count).toBe(1);
      await page.waitForTimeout(400); // the reply is in; the home page is still on its way
      await expect(scope(page).getByRole('button', { name: m.loggingOut })).toBeDisabled();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
      expect(out.count).toBe(1);
    });
  });
}

test('a network failure while logging out is reported and nothing is lost', async ({ page }) => {
  await mock(page, ME, loggedIn());
  await page.route(LOGOUT, (r) =>
    r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.abort(),
  );
  await page.goto('/en/register/complete');
  await scope(page).getByRole('button', { name: messages.en.auth.ready.logout }).click();
  await expect(alertOf(page)).toHaveText(messages.en.auth.mobile.network);
  await expect(page).toHaveURL(/\/en\/register\/complete/);
});

test('the page never scrolls sideways at 320 px in Hindi', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await mock(page, ME, loggedIn());
  await page.goto('/hi/register/complete');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.hi.auth.ready.title);
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(wide).toBe(false);
});

test('the keyboard reaches the later link and the log out button', async ({ page }) => {
  await mock(page, ME, loggedIn());
  await page.goto('/en/register/complete');
  const m = messages.en.auth.ready;
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.keyboard.press('Tab'); // the disabled button is skipped
  await expect(page.getByRole('link', { name: m.later })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(scope(page).getByRole('button', { name: m.logout })).toBeFocused();
});
