import { expect, test, type Page, type Route } from '@playwright/test';
import { messages } from '@kmm/i18n';

const LOCALES = ['en', 'mr', 'hi'] as const;
const API = 'http://localhost:4000';
const OTP_REQUEST = `${API}/api/v1/auth/otp/request`;

const cors = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'content-type,x-csrf-token',
  'access-control-expose-headers': 'Retry-After',
};

/** Answers the OTP request itself and the browser's preflight, and records what was sent. */
async function mockOtpRequest(
  page: Page,
  answer: (route: Route) => Promise<void> | void,
): Promise<{ bodies: unknown[] }> {
  const seen = { bodies: [] as unknown[] };
  await page.route(OTP_REQUEST, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    seen.bodies.push(req.postDataJSON());
    return answer(route);
  });
  return seen;
}
const ok = (route: Route) =>
  route.fulfill({
    status: 200,
    headers: { ...cors, 'content-type': 'application/json' },
    json: { data: { resendAfterSeconds: 30 } },
  });
const fail =
  (status: number, code: string, headers: Record<string, string> = {}, details?: object) =>
  (route: Route) =>
    route.fulfill({
      status,
      headers: { ...cors, 'content-type': 'application/json', ...headers },
      json: { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    });

const PAGES = [
  { path: 'register', purpose: 'SIGNUP', copy: 'register' },
  { path: 'login', purpose: 'LOGIN', copy: 'login' },
] as const;

/**
 * The message under the number box. Scoped to the form because Next.js also
 * keeps its own `role="alert"` route announcer on every page.
 */
const formAlert = (page: Page) => page.locator('form').getByRole('alert');

for (const locale of LOCALES) {
  for (const p of PAGES) {
    test.describe(`${p.path} in ${locale}`, () => {
      const m = messages[locale].auth;

      test('shows the right words, labels the field and has no stray requests or errors', async ({
        page,
      }) => {
        const external: string[] = [];
        const errors: string[] = [];
        page.on('request', (r) => {
          const u = r.url();
          if (!u.startsWith('http://localhost:3000') && !u.startsWith('data:')) external.push(u);
        });
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (c) => c.type() === 'error' && errors.push(c.text()));

        await page.goto(`/${locale}/${p.path}`);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(m[p.copy].title);
        await expect(page).toHaveTitle(
          new RegExp(m[p.copy].title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        );
        await expect(page.getByLabel(m.mobile.label)).toBeVisible();
        await expect(page.getByLabel(m.mobile.label)).toHaveAttribute('inputmode', 'numeric');
        await expect(page.getByRole('button', { name: m[p.copy].submit })).toBeEnabled();
        expect(external).toEqual([]);
        expect(errors).toEqual([]);
      });

      test('cleans the number as it is typed or pasted, including Devanagari digits', async ({
        page,
      }) => {
        await page.goto(`/${locale}/${p.path}`);
        const input = page.getByLabel(m.mobile.label);
        await input.fill('९८७६५४३२१०');
        await expect(input).toHaveValue('9876543210');
        await input.fill('+91 98765 43210');
        await expect(input).toHaveValue('9876543210');
        await input.fill('09876543210');
        await expect(input).toHaveValue('9876543210');
        await input.fill('98ab76');
        await expect(input).toHaveValue('9876');
      });

      test('an empty or wrong number is refused on the page, without calling the API', async ({
        page,
      }) => {
        const seen = await mockOtpRequest(page, ok);
        await page.goto(`/${locale}/${p.path}`);
        const input = page.getByLabel(m.mobile.label);
        const submit = page.getByRole('button', { name: m[p.copy].submit });

        await submit.click();
        await expect(formAlert(page)).toHaveText(m.mobile.required);
        await expect(input).toBeFocused();

        await input.fill('12345');
        await expect(formAlert(page)).toBeHidden(); // typing clears the message
        await submit.click();
        await expect(formAlert(page)).toHaveText(m.mobile.invalid);
        await expect(input).toHaveAttribute('aria-invalid', 'true');

        await input.fill('5876543210'); // must start with 6 to 9
        await submit.click();
        await expect(formAlert(page)).toHaveText(m.mobile.invalid);
        expect(seen.bodies).toEqual([]);
      });

      test('a good number asks for a code once, then moves on to the code screen', async ({
        page,
      }) => {
        const seen = await mockOtpRequest(page, async (route) => {
          await new Promise((r) => setTimeout(r, 300)); // long enough to double-click
          await ok(route);
        });
        await page.goto(`/${locale}/${p.path}`);
        await page.getByLabel(m.mobile.label).fill('९८७६५४३२१०');
        const submit = page.getByRole('button', { name: m[p.copy].submit });
        await submit.dblclick();
        await expect(page.getByRole('button', { name: m.mobile.sending })).toBeDisabled();

        await expect(page).toHaveURL(new RegExp(`/${locale}/verify$`));
        expect(seen.bodies).toEqual([
          { mobile: '+919876543210', locale, purpose: p.purpose, captchaToken: 'dev-none' },
        ]);
        const pending = await page.evaluate(() => sessionStorage.getItem('kmm.auth.pending-otp'));
        expect(JSON.parse(pending ?? '{}')).toMatchObject({
          purpose: p.purpose,
          mobile: '+919876543210',
        });
        // The number is not in the address bar.
        expect(page.url()).not.toContain('9876543210');
      });

      test('a cooldown reply means a code was just sent, so it carries on too', async ({
        page,
      }) => {
        await mockOtpRequest(
          page,
          fail(429, 'OTP_COOLDOWN', { 'retry-after': '17' }, { retryAfterSeconds: 17 }),
        );
        await page.goto(`/${locale}/${p.path}`);
        await page.getByLabel(m.mobile.label).fill('9876543210');
        await page.getByRole('button', { name: m[p.copy].submit }).click();
        await expect(page).toHaveURL(new RegExp(`/${locale}/verify$`));
        const pending = JSON.parse(
          (await page.evaluate(() => sessionStorage.getItem('kmm.auth.pending-otp'))) ?? '{}',
        );
        expect(pending.resendAvailableAt).toBeGreaterThan(Date.now() + 10_000);
        expect(pending.resendAvailableAt).toBeLessThan(Date.now() + 20_000);
      });

      test('rate limiting shows the message and a countdown, then lets the person try again', async ({
        page,
      }) => {
        await mockOtpRequest(
          page,
          fail(429, 'RATE_LIMITED', { 'retry-after': '3' }, { retryAfterSeconds: 3 }),
        );
        await page.goto(`/${locale}/${p.path}`);
        await page.getByLabel(m.mobile.label).fill('9876543210');
        await page.getByRole('button', { name: m[p.copy].submit }).click();
        await expect(formAlert(page)).toHaveText(messages[locale].errors.RATE_LIMITED);
        const waiting = page.getByRole('button', { name: /\d/ });
        await expect(waiting).toBeDisabled();
        await expect(page.getByRole('button', { name: m[p.copy].submit })).toBeEnabled({
          timeout: 8_000,
        });
        await expect(page).toHaveURL(new RegExp(`/${locale}/${p.path}$`));
      });

      test('other server errors and a dropped connection show their own message and keep the number', async ({
        page,
      }) => {
        const cases = [
          [fail(429, 'OTP_SEND_LIMIT'), messages[locale].errors.OTP_SEND_LIMIT],
          [fail(400, 'CAPTCHA_FAILED'), messages[locale].errors.CAPTCHA_FAILED],
          [fail(503, 'SMS_UNAVAILABLE'), messages[locale].errors.SMS_UNAVAILABLE],
          [fail(500, 'SOMETHING_NEW'), m.mobile.unexpected],
          [(route: Route) => route.abort('failed'), m.mobile.network],
        ] as const;
        let current: (route: Route) => Promise<void> | void = ok;
        await mockOtpRequest(page, (route) => current(route));
        await page.goto(`/${locale}/${p.path}`);
        const input = page.getByLabel(m.mobile.label);
        await input.fill('9876543210');
        for (const [answer, text] of cases) {
          current = answer;
          await page.getByRole('button', { name: m[p.copy].submit }).click();
          await expect(formAlert(page)).toHaveText(text);
          await expect(input).toHaveValue('9876543210');
          await expect(page.getByRole('button', { name: m[p.copy].submit })).toBeEnabled();
        }
      });
    });
  }
}

test('pressing the button twice quickly asks for only one code', async ({ page }) => {
  const seen = await mockOtpRequest(page, async (route) => {
    await new Promise((r) => setTimeout(r, 600)); // keep the first request in flight
    return ok(route);
  });
  await page.goto('/en/register');
  await page.getByLabel(messages.en.auth.mobile.label).fill('9876543210');
  const button = page.getByRole('button', { name: messages.en.auth.register.submit });
  // Two submits in the same tick: nothing can re-render between them.
  await button.evaluate((el) => {
    const form = el.closest('form')!;
    form.requestSubmit();
    form.requestSubmit();
  });
  await page.waitForURL('**/en/verify');
  expect(seen.bodies).toHaveLength(1);
});

test('the two screens link to each other, and the home page leads to registration', async ({
  page,
}) => {
  await page.goto('/en/register');
  await page.getByRole('link', { name: messages.en.auth.register.loginLink }).click();
  await expect(page).toHaveURL(/\/en\/login$/);
  await page.getByRole('link', { name: messages.en.auth.login.registerLink }).click();
  await expect(page).toHaveURL(/\/en\/register$/);
  await page.getByRole('link', { name: messages.en.auth.back }).click();
  await expect(page).toHaveURL(/\/en$/);
  await page.getByRole('link', { name: messages.en.home.cta }).click();
  await expect(page).toHaveURL(/\/en\/register$/);
});

test('the legal notice links to the terms and the privacy policy', async ({ page }) => {
  await page.goto('/mr/register');
  const notice = page.locator('p', { hasText: 'अटी व शर्ती' });
  await expect(notice.getByRole('link', { name: 'अटी व शर्ती' })).toHaveAttribute(
    'href',
    '/mr/terms',
  );
  await expect(notice.getByRole('link', { name: /गोपनीयता/ })).toHaveAttribute(
    'href',
    '/mr/privacy',
  );
});

test('the page never scrolls sideways, even at 320 px with the longest (Hindi) text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/hi/register', '/hi/login', '/mr/register', '/en/login']) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
