import { type Page, type Route } from '@playwright/test';
import { expect, test, isOutside, isProblem } from './fixtures';
import { messages } from '@kmm/i18n';

/**
 * The code screen against a MOCKED API (page.route). It proves what the screen does with each
 * answer; it does not prove the real API, SMS delivery or cookies. See real-api.spec.ts for that.
 */

const LOCALES = ['en', 'mr', 'hi'] as const;
const API = 'http://localhost:4000';
const VERIFY = `${API}/api/v1/auth/otp/verify`;
const REQUEST = `${API}/api/v1/auth/otp/request`;
const MOBILE = '+919876543210';
const KEY = 'kmm.auth.pending-otp';

const cors = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'content-type,x-csrf-token',
  'access-control-expose-headers': 'Retry-After',
};

async function mock(
  page: Page,
  url: string,
  answer: (route: Route) => Promise<void> | void,
): Promise<{ bodies: unknown[] }> {
  const seen = { bodies: [] as unknown[] };
  await page.route(url, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    seen.bodies.push(req.postDataJSON());
    return answer(route);
  });
  return seen;
}
const json =
  (status: number, body: object, headers: Record<string, string> = {}) =>
  (r: Route) =>
    r.fulfill({
      status,
      headers: { ...cors, 'content-type': 'application/json', ...headers },
      json: body,
    });
const verified = (outcome: 'LOGIN' | 'SIGNUP') => json(200, { data: { outcome } });
const ME = 'http://localhost:4000/api/v1/me/session';
const loggedIn = json(200, {
  data: { account: { id: 'u1', status: 'ACTIVE', locale: 'en' }, csrfToken: 'csrf' },
});
const sent = json(200, { data: { resendAfterSeconds: 30 } });
const fail = (
  status: number,
  code: string,
  details?: object,
  headers: Record<string, string> = {},
) =>
  json(
    status,
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    headers,
  );

interface Pending {
  purpose?: 'SIGNUP' | 'LOGIN';
  mobile?: string;
  /** Seconds until a new code may be asked for (0: already allowed). */
  resendIn?: number;
  /** How long ago the screen state was saved. */
  ageMs?: number;
}

/** Puts the state the mobile-entry screen leaves behind into this tab's session storage, once. */
async function seed(page: Page, p: Pending = {}) {
  const value = {
    purpose: p.purpose ?? 'LOGIN',
    mobile: p.mobile ?? MOBILE,
    resendIn: p.resendIn ?? 0,
    ageMs: p.ageMs ?? 0,
  };
  await page.addInitScript(
    ([key, v]) => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      sessionStorage.setItem(
        key as string,
        JSON.stringify({
          purpose: v.purpose,
          mobile: v.mobile,
          resendAvailableAt: Date.now() + v.resendIn * 1000,
          savedAt: Date.now() - v.ageMs,
        }),
      );
    },
    [KEY, value] as const,
  );
}

const formAlert = (page: Page) => page.locator('form').getByRole('alert');
const stored = (page: Page) => page.evaluate((k) => sessionStorage.getItem(k), KEY);
const codeBox = (page: Page, locale: (typeof LOCALES)[number]) =>
  page.getByLabel(messages[locale].auth.verify.codeLabel);

for (const locale of LOCALES) {
  const m = messages[locale].auth;
  const e = messages[locale].errors;
  const verifyButton = (page: Page) =>
    page.getByRole('button', { name: m.verify.submit, exact: true });
  const resendButton = (page: Page) =>
    page.getByRole('button', { name: m.verify.resend, exact: true });

  for (const purpose of ['LOGIN', 'SIGNUP'] as const) {
    test.describe(`code screen in ${locale}, ${purpose}`, () => {
      test('shows the right words, hides most of the number and has no stray requests or errors', async ({
        page,
      }) => {
        const external: string[] = [];
        const errors: string[] = [];
        page.on('request', (r) => {
          const u = r.url();
          if (isOutside(u)) external.push(u);
        });
        page.on('pageerror', (err) => errors.push(err.message));
        page.on('console', (c) => isProblem(c) && errors.push(c.text()));
        await seed(page, { purpose });

        await page.goto(`/${locale}/verify`);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.verify.title);
        await expect(page).toHaveTitle(new RegExp(m.verify.title));
        const box = codeBox(page, locale);
        await expect(box).toBeVisible();
        await expect(box).toBeFocused();
        await expect(box).toHaveAttribute('inputmode', 'numeric');
        await expect(box).toHaveAttribute('autocomplete', 'one-time-code');
        await expect(page.getByText('+91 ••••••3210')).toBeVisible();
        await expect(page.locator('body')).not.toContainText('9876543210');
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
        expect(external).toEqual([]);
        expect(errors).toEqual([]);
      });

      test('cleans the code as it is typed or pasted, including Devanagari digits', async ({
        page,
      }) => {
        await seed(page, { purpose });
        await page.goto(`/${locale}/verify`);
        const box = codeBox(page, locale);
        await box.fill('123 456');
        await expect(box).toHaveValue('123456');
        await box.fill('१२३४५६');
        await expect(box).toHaveValue('123456');
        await box.fill('12ab-34');
        await expect(box).toHaveValue('1234');
        await box.fill('987654321');
        await expect(box).toHaveValue('987654');
      });

      test('an incomplete code is refused on the page, without calling the API', async ({
        page,
      }) => {
        await seed(page, { purpose });
        const seen = await mock(page, VERIFY, verified('LOGIN'));
        await page.goto(`/${locale}/verify`);
        const box = codeBox(page, locale);

        await verifyButton(page).click();
        await expect(formAlert(page)).toHaveText(m.verify.incomplete);
        await expect(box).toBeFocused();
        await expect(box).toHaveAttribute('aria-invalid', 'true');

        await box.fill('12345');
        await expect(formAlert(page)).toBeHidden(); // typing clears the message
        await box.press('Enter');
        await expect(formAlert(page)).toHaveText(m.verify.incomplete);
        expect(seen.bodies).toEqual([]);
      });

      test('a right code is sent once, with the number and purpose, then moves on and forgets the state', async ({
        page,
      }) => {
        await seed(page, { purpose });
        const seen = await mock(page, VERIFY, verified(purpose));
        await mock(page, ME, loggedIn);
        await page.goto(`/${locale}/verify`);
        await codeBox(page, locale).fill('123456');
        await verifyButton(page).click();

        await page.waitForURL(
          purpose === 'SIGNUP'
            ? `**/${locale}/register/eligibility`
            : new RegExp(`/${locale}/account/?$`),
        );
        expect(seen.bodies).toEqual([{ mobile: MOBILE, purpose, code: '123456' }]);
        expect(await stored(page)).toBeNull();
      });

      test('a wrong code says so, how many tries are left, and clears the box', async ({
        page,
      }) => {
        await seed(page, { purpose });
        await mock(page, VERIFY, fail(400, 'OTP_INVALID', { attemptsLeft: 3 }));
        await page.goto(`/${locale}/verify`);
        const box = codeBox(page, locale);
        await box.fill('111111');
        await verifyButton(page).click();

        await expect(formAlert(page)).toContainText(e.OTP_INVALID);
        await expect(formAlert(page)).toContainText('3');
        await expect(box).toHaveValue('');
        await expect(box).toBeFocused();
        await expect(verifyButton(page)).toBeEnabled();
        expect(await stored(page)).not.toBeNull(); // still on this screen
      });

      test.describe('a code that can no longer work', () => {
        for (const [code, status, message] of [
          ['OTP_EXPIRED', 400, e.OTP_EXPIRED],
          ['OTP_TOO_MANY_ATTEMPTS', 429, e.OTP_TOO_MANY_ATTEMPTS],
        ] as const) {
          test(`${code}: says so, locks the box, and a new code unlocks it`, async ({ page }) => {
            await seed(page, { purpose });
            await mock(page, VERIFY, fail(status, code));
            const resent = await mock(page, REQUEST, sent);
            await page.goto(`/${locale}/verify`);
            const box = codeBox(page, locale);
            await box.fill('111111');
            await verifyButton(page).click();

            await expect(formAlert(page)).toHaveText(message);
            await expect(box).toHaveAttribute('readonly', '');
            await expect(verifyButton(page)).toBeDisabled();

            await resendButton(page).click();
            await expect(page.getByRole('status')).toHaveText(m.verify.resent);
            await expect(formAlert(page)).toBeHidden();
            await expect(box).not.toHaveAttribute('readonly', '');
            await expect(box).toBeFocused();
            await expect(verifyButton(page)).toBeEnabled();
            expect(resent.bodies).toEqual([
              { mobile: MOBILE, locale, purpose, captchaToken: 'dev-none' },
            ]);
          });
        }
      });

      test('rate limiting shows the message and a countdown, then lets the person try again', async ({
        page,
      }) => {
        await seed(page, { purpose });
        await mock(
          page,
          VERIFY,
          fail(429, 'RATE_LIMITED', { retryAfterSeconds: 2 }, { 'Retry-After': '2' }),
        );
        await page.goto(`/${locale}/verify`);
        await codeBox(page, locale).fill('123456');
        await verifyButton(page).click();

        await expect(formAlert(page)).toHaveText(e.RATE_LIMITED);
        await expect(page.getByRole('button', { name: /\d/ }).first()).toBeDisabled();
        await expect(verifyButton(page)).toBeEnabled({ timeout: 6000 });
        await expect(codeBox(page, locale)).toHaveValue('123456'); // the typed code is kept
      });

      test('network trouble and server errors show their own message and keep the code', async ({
        page,
      }) => {
        await seed(page, { purpose });
        await page.goto(`/${locale}/verify`);
        const box = codeBox(page, locale);
        await box.fill('123456');

        for (const [answer, text] of [
          [(r: Route) => r.abort('connectionrefused'), m.mobile.network],
          [fail(503, 'SERVICE_UNAVAILABLE'), e.SERVICE_UNAVAILABLE],
          [json(500, { oops: true }), m.mobile.unexpected],
        ] as const) {
          await page.unroute(VERIFY);
          await mock(page, VERIFY, answer);
          await verifyButton(page).click();
          await expect(formAlert(page)).toHaveText(text);
          await expect(box).toHaveValue('123456');
          await expect(verifyButton(page)).toBeEnabled();
        }
      });

      test('resend: waits out the cooldown, asks once, shows it was sent and starts a new wait', async ({
        page,
      }) => {
        await seed(page, { purpose, resendIn: 2 });
        const seen = await mock(page, REQUEST, sent);
        await page.goto(`/${locale}/verify`);

        await expect(page.getByRole('button', { name: /\d/ })).toBeDisabled(); // counting down
        await expect(resendButton(page)).toBeEnabled({ timeout: 6000 });
        await resendButton(page).click();

        await expect(page.getByRole('status')).toHaveText(m.verify.resent);
        await expect(page.getByRole('button', { name: /\d/ })).toBeDisabled(); // 30 s again
        expect(seen.bodies).toEqual([
          { mobile: MOBILE, locale, purpose, captchaToken: 'dev-none' },
        ]);
        const saved = JSON.parse((await stored(page)) ?? '{}') as { resendAvailableAt: number };
        expect(saved.resendAvailableAt).toBeGreaterThan(Date.now() + 20_000);
      });
    });
  }

  test.describe(`code screen in ${locale}`, () => {
    test('a code just sent (cooldown answer to resend) is reported, not treated as a failure', async ({
      page,
    }) => {
      await seed(page);
      await mock(
        page,
        REQUEST,
        fail(429, 'OTP_COOLDOWN', { retryAfterSeconds: 12 }, { 'Retry-After': '12' }),
      );
      await page.goto(`/${locale}/verify`);
      await resendButton(page).click();
      await expect(page.getByRole('status')).toHaveText(m.verify.alreadySent);
      await expect(formAlert(page)).toBeHidden();
      await expect(page.getByRole('button', { name: /\d/ })).toBeDisabled();
    });

    test('a spent code stays locked when the server says a code was just sent', async ({
      page,
    }) => {
      await seed(page);
      await mock(page, VERIFY, fail(429, 'OTP_TOO_MANY_ATTEMPTS'));
      await mock(
        page,
        REQUEST,
        fail(429, 'OTP_COOLDOWN', { retryAfterSeconds: 12 }, { 'Retry-After': '12' }),
      );
      await page.goto(`/${locale}/verify`);
      await codeBox(page, locale).fill('123456');
      await verifyButton(page).click();
      await expect(formAlert(page)).toHaveText(e.OTP_TOO_MANY_ATTEMPTS);

      await resendButton(page).click();
      // Nothing new was sent, so the old code stays refused and only the wait is shown.
      await expect(page.getByRole('button', { name: /\d/ })).toBeDisabled();
      await expect(formAlert(page)).toBeHidden();
      await expect(page.getByRole('status')).toBeHidden();
      await expect(codeBox(page, locale)).toHaveAttribute('readonly', '');
      await expect(verifyButton(page)).toBeDisabled();
    });

    test('resend problems show their message and keep the screen usable', async ({ page }) => {
      await seed(page);
      await page.goto(`/${locale}/verify`);
      for (const [answer, text] of [
        [fail(429, 'OTP_SEND_LIMIT'), e.OTP_SEND_LIMIT],
        [fail(503, 'SMS_UNAVAILABLE'), e.SMS_UNAVAILABLE],
        [(r: Route) => r.abort('connectionrefused'), m.mobile.network],
      ] as const) {
        await page.unroute(REQUEST);
        await mock(page, REQUEST, answer);
        await resendButton(page).click();
        await expect(formAlert(page)).toHaveText(text);
        await expect(resendButton(page)).toBeEnabled();
        await expect(codeBox(page, locale)).toBeEditable();
      }
    });

    test('pressing verify or resend twice quickly sends only one request', async ({ page }) => {
      await seed(page);
      const slow = (answer: (r: Route) => Promise<void> | void) => async (r: Route) => {
        await new Promise((res) => setTimeout(res, 500)); // keep the first request in flight
        return answer(r);
      };
      const verifySeen = await mock(page, VERIFY, slow(verified('LOGIN')));
      await mock(page, ME, loggedIn);
      await page.goto(`/${locale}/verify`);
      await codeBox(page, locale).fill('123456');
      // Two submits in the same tick: nothing can re-render between them.
      await verifyButton(page).evaluate((el) => {
        const form = el.closest('form')!;
        form.requestSubmit();
        form.requestSubmit();
      });
      await page.waitForURL(new RegExp(`/${locale}/account/?$`));
      expect(verifySeen.bodies).toHaveLength(1);

      const page2 = await page.context().newPage();
      await seed(page2);
      const resendSeen = await mock(page2, REQUEST, slow(sent));
      await page2.goto(`/${locale}/verify`);
      await resendButton(page2).evaluate((el) => {
        (el as HTMLButtonElement).click();
        (el as HTMLButtonElement).click();
      });
      await expect(page2.getByRole('status')).toHaveText(m.verify.resent);
      expect(resendSeen.bodies).toHaveLength(1);
    });

    test('a LOGIN answer wins over the screen the person started on', async ({ page }) => {
      // Registering with a number that already has an account ends in a login session.
      await seed(page, { purpose: 'SIGNUP' });
      await mock(page, VERIFY, verified('LOGIN'));
      await mock(page, ME, loggedIn);
      await page.goto(`/${locale}/verify`);
      await codeBox(page, locale).fill('123456');
      await verifyButton(page).click();
      await page.waitForURL(new RegExp(`/${locale}/account/?$`));
    });

    test('change number goes back to the right screen and forgets the number', async ({ page }) => {
      for (const [purpose, path] of [
        ['SIGNUP', 'register'],
        ['LOGIN', 'login'],
      ] as const) {
        const p = await page.context().newPage();
        await seed(p, { purpose });
        await p.goto(`/${locale}/verify`);
        await p.getByRole('link', { name: m.verify.changeNumber }).click();
        await p.waitForURL(`**/${locale}/${path}`);
        expect(await stored(p)).toBeNull();
        await p.close();
      }
    });

    test.describe('nothing to verify', () => {
      for (const [name, setup] of [
        ['no saved state', async () => undefined],
        ['saved state that is too old', (p: Page) => seed(p, { ageMs: 16 * 60_000 })],
        [
          'damaged saved state',
          (p: Page) =>
            p.addInitScript((k) => sessionStorage.setItem(k, '{"purpose":"ADMIN"}'), KEY),
        ],
      ] as const) {
        test(`${name}: explains and offers a way back`, async ({ page }) => {
          await setup(page);
          const seen = await mock(page, VERIFY, verified('LOGIN'));
          await page.goto(`/${locale}/verify`);
          await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.verify.missing.title);
          await expect(page.getByLabel(m.verify.codeLabel)).toHaveCount(0);
          await page.getByRole('link', { name: m.verify.missing.restart }).click();
          await page.waitForURL(`**/${locale}/register`);
          expect(seen.bodies).toEqual([]);
        });
      }

      test('offers login too', async ({ page }) => {
        await page.goto(`/${locale}/verify`);
        await page.locator('#main').getByRole('link', { name: m.register.loginLink }).click();
        await page.waitForURL(`**/${locale}/login`);
      });
    });
  });
}

test('the keyboard can do everything: type, submit with Enter, reach resend and change number', async ({
  page,
}) => {
  const m = messages.en.auth;
  await seed(page, { purpose: 'SIGNUP', resendIn: 60 });
  const seen = await mock(page, VERIFY, verified('SIGNUP'));
  await page.goto('/en/verify');
  await expect(codeBox(page, 'en')).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: m.verify.submit, exact: true })).toBeFocused();
  // Resend is counting down, so it is skipped: the next stop is "change number".
  await expect(page.getByRole('button', { name: /\d/ })).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: m.verify.changeNumber })).toBeFocused();

  await codeBox(page, 'en').focus();
  await page.keyboard.type('246810');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/en/register/eligibility');
  expect(seen.bodies).toEqual([{ mobile: MOBILE, purpose: 'SIGNUP', code: '246810' }]);
});

test('with no wait left, Tab reaches resend and Enter asks for one new code', async ({ page }) => {
  const m = messages.en.auth;
  await seed(page, { resendIn: 0 });
  const seen = await mock(page, REQUEST, sent);
  await page.goto('/en/verify');
  await expect(codeBox(page, 'en')).toBeFocused();
  await page.keyboard.press('Tab'); // verify
  await page.keyboard.press('Tab'); // resend
  await expect(page.getByRole('button', { name: m.verify.resend, exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText(m.verify.resent);
  expect(seen.bodies).toHaveLength(1);
});

test('the page never scrolls sideways, even at 320 px with the longest (Hindi) text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await seed(page);
  await page.goto('/hi/verify');
  await codeBox(page, 'hi').fill('123456');
  await mock(page, VERIFY, fail(400, 'OTP_INVALID', { attemptsLeft: 4 }));
  await page.getByRole('button', { name: messages.hi.auth.verify.submit, exact: true }).click();
  await expect(formAlert(page)).toContainText(messages.hi.errors.OTP_INVALID);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
