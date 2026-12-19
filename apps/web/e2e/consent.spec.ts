import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { messages } from '@kmm/i18n';

/**
 * The consent screen and the account-ready page against a MOCKED API (page.route). It proves
 * what the screen sends and what it does with each answer; the real database, cookies and
 * idempotency are checked in real-api.spec.ts.
 */

const LOCALES = ['en', 'mr', 'hi'] as const;
type Locale = (typeof LOCALES)[number];
const API = 'http://localhost:4000/api/v1';
const CONSENTS = `${API}/legal/consents/current`;
const COMPLETE = `${API}/auth/signup/complete`;
const ME = `${API}/me/session`;

const cors = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'content-type,x-csrf-token,idempotency-key',
  'access-control-expose-headers': 'Retry-After,Idempotent-Replayed',
};

interface Seen {
  bodies: unknown[];
  keys: (string | undefined)[];
  count: number;
}
async function mock(
  page: Page,
  url: string,
  answer: (route: Route, n: number) => Promise<void> | void,
): Promise<Seen> {
  const seen: Seen = { bodies: [], keys: [], count: 0 };
  await page.route(url, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    seen.count += 1;
    if (req.method() === 'POST') {
      seen.bodies.push(req.postDataJSON());
      seen.keys.push(req.headers()['idempotency-key']);
    }
    return answer(route, seen.count);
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

/** Every type in every language, as the API lists them. Ids say what they are. */
const consentRows = () =>
  LOCALES.flatMap((locale) =>
    ['TERMS', 'PRIVACY', 'AGE_DECLARATION', 'COMMUNITY_DECLARATION'].map((type) => ({
      id: `${type.toLowerCase()}-${locale}`,
      type,
      locale,
      version: 1,
      contentHash: 'h',
      effectiveAt: '2026-01-01T00:00:00Z',
    })),
  );
const consentsOk = json(200, { data: { consents: consentRows() } });
const created = json(201, { data: { created: true } });
const loggedIn = json(200, {
  data: { account: { id: 'u1', status: 'ACTIVE', locale: 'en' }, csrfToken: 'csrf' },
});
const notLoggedIn = fail(401, 'UNAUTHENTICATED');

async function open(page: Page, locale: Locale) {
  await mock(page, CONSENTS, consentsOk);
  await page.goto(`/${locale}/register/consent`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    messages[locale].auth.consent.title,
  );
}

type Who = 'SELF' | 'SON' | 'DAUGHTER' | 'BROTHER' | 'SISTER' | 'OTHER_FAMILY';
const c = (locale: Locale) => messages[locale].auth.consent;
const form = (page: Page) => page.locator('form');
const submitButton = (page: Page, locale: Locale) =>
  page.getByRole('button', { name: c(locale).submit, exact: true });
const pickWho = (page: Page, locale: Locale, who: Who) =>
  page.getByText(c(locale).createdFor[who], { exact: true }).click();
const termsBox = (page: Page): Locator => page.getByRole('checkbox').first();
const privacyBox = (page: Page): Locator => page.getByRole('checkbox').nth(1);
const alerts = (page: Page) => form(page).getByRole('alert');

/** A fully filled form: for SON, both boxes ticked. */
async function fill(page: Page, locale: Locale, who: Who = 'SON') {
  await pickWho(page, locale, who);
  await termsBox(page).check();
  await privacyBox(page).check();
}

for (const locale of LOCALES) {
  const m = messages[locale].auth;
  const e = messages[locale].errors;
  const k = m.consent;

  test.describe(`consent in ${locale}`, () => {
    test('shows the right words, nothing chosen or ticked, and links the documents', async ({
      page,
    }) => {
      const external: string[] = [];
      const errors: string[] = [];
      page.on('request', (r) => {
        const u = r.url();
        if (!u.startsWith('http://localhost:3000') && !u.startsWith(API) && !u.startsWith('data:'))
          external.push(u);
      });
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));

      await open(page, locale);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page).toHaveTitle(new RegExp(k.title));
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.getByRole('group', { name: k.createdFor.legend })).toBeVisible();
      for (const who of ['SELF', 'SON', 'DAUGHTER', 'BROTHER', 'SISTER', 'OTHER_FAMILY'] as const) {
        await expect(
          page.getByRole('radio', { name: k.createdFor[who], exact: true }),
        ).not.toBeChecked();
      }
      await expect(page.getByRole('checkbox')).toHaveCount(2);
      await expect(termsBox(page)).not.toBeChecked();
      await expect(privacyBox(page)).not.toBeChecked();

      // The documents open in a new tab, so the form (and what was ticked) is not lost.
      const terms = form(page).locator('a[href$="/terms"]');
      const privacy = form(page).locator('a[href$="/privacy"]');
      await expect(terms).toHaveAttribute('target', '_blank');
      await expect(terms).toHaveAttribute('rel', /noopener/);
      await expect(privacy).toHaveAttribute('target', '_blank');
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('unanswered choices are named on the page, focus moves to the first, nothing is sent', async ({
      page,
    }) => {
      const sent = await mock(page, COMPLETE, created);
      await open(page, locale);

      await submitButton(page, locale).click();
      await expect(alerts(page)).toHaveCount(3);
      await expect(page.getByRole('radio', { name: k.createdFor.SELF, exact: true })).toBeFocused();

      await pickWho(page, locale, 'SELF');
      await expect(alerts(page)).toHaveCount(2); // answering clears that message
      await termsBox(page).check();
      await submitButton(page, locale).click();
      await expect(alerts(page)).toHaveCount(1);
      await expect(alerts(page).first()).toHaveText(k.mustAccept);
      await expect(privacyBox(page)).toBeFocused();
      expect(sent.count).toBe(0);
    });

    test('sends who it is for, this language’s Terms and Privacy ids, and a key; then checks the login and finishes', async ({
      page,
    }) => {
      const sent = await mock(page, COMPLETE, created);
      await mock(page, ME, loggedIn);
      await open(page, locale);
      await fill(page, locale, 'SON');
      await submitButton(page, locale).click();

      await page.waitForURL(`**/${locale}/register/complete`);
      expect(sent.bodies).toEqual([
        {
          createdFor: 'SON',
          locale,
          consents: [
            { consentVersionId: `terms-${locale}` },
            { consentVersionId: `privacy-${locale}` },
          ],
        },
      ]);
      expect(sent.keys[0]).toMatch(/^[0-9a-f-]{36}$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.ready.title);
    });

    test('a lost reply is retried with the same key; a replay carries no login, so the person logs in', async ({
      page,
    }) => {
      // First the reply is lost (the account may well exist); the retry is a replayed answer.
      const sent = await mock(page, COMPLETE, (route, n) =>
        n === 1 ? route.abort('connectionreset') : created(route),
      );
      await mock(page, ME, notLoggedIn);
      await open(page, locale);
      await fill(page, locale, 'DAUGHTER');

      await submitButton(page, locale).click();
      await expect(alerts(page).last()).toHaveText(m.mobile.network);
      await expect(
        page.getByRole('radio', { name: k.createdFor.DAUGHTER, exact: true }),
      ).toBeChecked();
      await expect(termsBox(page)).toBeChecked();

      await submitButton(page, locale).click();
      await page.waitForURL(`**/${locale}/login`);
      expect(sent.keys).toHaveLength(2);
      expect(sent.keys[1]).toBe(sent.keys[0]);
    });

    test('changing the details changes the key', async ({ page }) => {
      const sent = await mock(page, COMPLETE, fail(503, 'SERVICE_UNAVAILABLE'));
      await open(page, locale);
      await fill(page, locale, 'SELF');
      await submitButton(page, locale).click();
      await expect(alerts(page).last()).toHaveText(e.SERVICE_UNAVAILABLE);

      await pickWho(page, locale, 'SISTER');
      await submitButton(page, locale).click();
      await expect.poll(() => sent.keys.length).toBe(2);
      expect(sent.keys[1]).not.toBe(sent.keys[0]);
    });

    test.describe('answers that send the person elsewhere', () => {
      for (const [name, answer, path, link] of [
        [
          'SESSION_EXPIRED',
          fail(401, 'SESSION_EXPIRED'),
          'register',
          m.eligibility.sessionEnded.restart,
        ],
        [
          'UNAUTHENTICATED',
          fail(401, 'UNAUTHENTICATED'),
          'register',
          m.eligibility.sessionEnded.restart,
        ],
        [
          'ELIGIBILITY_REQUIRED',
          fail(409, 'ELIGIBILITY_REQUIRED'),
          'register/eligibility',
          k.eligibilityRequired.cta,
        ],
        ['CONFLICT', fail(409, 'CONFLICT'), 'login', k.conflict.login],
      ] as const) {
        test(`${name}: explains and offers the way on`, async ({ page }) => {
          await mock(page, COMPLETE, answer);
          await open(page, locale);
          await fill(page, locale);
          await submitButton(page, locale).click();

          await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
          await expect(page.getByRole('checkbox')).toHaveCount(0);
          await page.getByRole('link', { name: link }).click();
          await page.waitForURL(`**/${locale}/${path}`);
        });
      }
    });

    test('Terms or Privacy replaced while the page was open: reloaded, boxes cleared, asked again', async ({
      page,
    }) => {
      const reloaded = await mock(page, CONSENTS, consentsOk);
      await mock(page, COMPLETE, fail(422, 'VALIDATION_FAILED', { fields: [] }));
      await page.goto(`/${locale}/register/consent`);
      await fill(page, locale);
      await submitButton(page, locale).click();

      await expect(alerts(page).last()).toHaveText(k.updated);
      await expect(termsBox(page)).not.toBeChecked();
      await expect(privacyBox(page)).not.toBeChecked();
      await expect(page.getByRole('radio', { name: k.createdFor.SON, exact: true })).toBeChecked();
      expect(reloaded.count).toBe(2);
    });

    test('rate limiting shows the message and a countdown, keeps the choices, then lets the person try again', async ({
      page,
    }) => {
      await mock(
        page,
        COMPLETE,
        fail(429, 'RATE_LIMITED', { retryAfterSeconds: 2 }, { 'Retry-After': '2' }),
      );
      await open(page, locale);
      await fill(page, locale);
      await submitButton(page, locale).click();

      await expect(alerts(page).last()).toHaveText(e.RATE_LIMITED);
      await expect(page.getByRole('button', { name: /\d/ })).toBeDisabled();
      await expect(submitButton(page, locale)).toBeEnabled({ timeout: 6000 });
      await expect(termsBox(page)).toBeChecked();
    });

    test('server errors and the unexpected show a message and keep the choices', async ({
      page,
    }) => {
      await open(page, locale);
      await fill(page, locale);
      for (const [answer, text] of [
        [fail(503, 'SERVICE_UNAVAILABLE'), e.SERVICE_UNAVAILABLE],
        [fail(422, 'CONSENT_REQUIRED', { missing: ['TERMS'] }), e.CONSENT_REQUIRED],
        [json(500, { oops: true }), m.mobile.unexpected],
      ] as const) {
        await page.unroute(COMPLETE);
        await mock(page, COMPLETE, answer);
        await submitButton(page, locale).click();
        await expect(alerts(page).last()).toHaveText(text);
        await expect(termsBox(page)).toBeChecked();
        await expect(submitButton(page, locale)).toBeEnabled();
      }
    });

    test.describe('the consent list cannot be loaded', () => {
      for (const [name, answer] of [
        ['network failure', (r: Route) => r.abort('connectionrefused')],
        ['server error', fail(503, 'SERVICE_UNAVAILABLE')],
        ['no Terms in this language', json(200, { data: { consents: [] } })],
      ] as const) {
        test(`${name}: says so, offers a retry, and works once it can load`, async ({ page }) => {
          const seen = await mock(page, CONSENTS, (route, n) =>
            n === 1 ? answer(route) : consentsOk(route),
          );
          await page.goto(`/${locale}/register/consent`);
          await expect(page.getByText(k.loadFailed.body)).toBeVisible();
          await expect(page.getByRole('checkbox')).toHaveCount(0); // nothing to accept yet

          await page.getByRole('button', { name: k.loadFailed.retry }).click();
          await expect(page.getByRole('checkbox')).toHaveCount(2);
          expect(seen.count).toBe(2);
        });
      }
    });

    test('pressing Create account twice quickly sends only one request', async ({ page }) => {
      const sent = await mock(page, COMPLETE, async (route) => {
        await new Promise((r) => setTimeout(r, 500)); // keep the first request in flight
        return created(route);
      });
      await mock(page, ME, loggedIn);
      await open(page, locale);
      await fill(page, locale);
      // Two submits in the same tick: nothing can re-render between them.
      await submitButton(page, locale).evaluate((el) => {
        const f = el.closest('form')!;
        f.requestSubmit();
        f.requestSubmit();
      });
      await page.waitForURL(`**/${locale}/register/complete`);
      expect(sent.count).toBe(1);
    });

    test('after success the button stays locked until the next page arrives', async ({ page }) => {
      const sent = await mock(page, COMPLETE, created);
      await mock(page, ME, loggedIn);
      // Hold the next page back, so there is a moment where the old screen is still showing.
      await page.route(`**/${locale}/register/complete**`, async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      await open(page, locale);
      await fill(page, locale);
      await submitButton(page, locale).click();

      await expect.poll(() => sent.count).toBe(1);
      await expect(page.getByRole('button', { name: c(locale).submitting })).toBeDisabled();
      await page.getByRole('button', { name: c(locale).submitting }).click({ force: true });
      await page.waitForURL(`**/${locale}/register/complete`);
      expect(sent.count).toBe(1);
    });

    test('the account-ready page has its words and a way home', async ({ page }) => {
      await page.goto(`/${locale}/register/complete`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.ready.title);
      await expect(page.getByText(m.ready.body)).toBeVisible();
      await page.getByRole('link', { name: m.ready.home }).click();
      await page.waitForURL(new RegExp(`/${locale}/?$`));
    });
  });
}

test('the keyboard can do everything: choose, tick, and create the account', async ({ page }) => {
  const sent = await mock(page, COMPLETE, created);
  await mock(page, ME, loggedIn);
  await open(page, 'en');

  await page.getByRole('radio', { name: c('en').createdFor.SELF, exact: true }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown'); // within the group: the next choice
  await page.keyboard.press('ArrowUp');
  await expect(
    page.getByRole('radio', { name: c('en').createdFor.SELF, exact: true }),
  ).toBeChecked();
  await page.keyboard.press('Tab'); // out of the group, to the Terms box
  await expect(termsBox(page)).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab'); // the Terms link is a stop of its own
  await expect(form(page).locator('a[href$="/terms"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(privacyBox(page)).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(form(page).locator('a[href$="/privacy"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(submitButton(page, 'en')).toBeFocused();
  await page.keyboard.press('Enter');

  await page.waitForURL('**/en/register/complete');
  expect((sent.bodies[0] as { createdFor: string }).createdFor).toBe('SELF');
});

test('the page never scrolls sideways, even at 320 px with the longest (Hindi) text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mock(page, COMPLETE, fail(429, 'RATE_LIMITED', { retryAfterSeconds: 30 }));
  await open(page, 'hi');
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  await submitButton(page, 'hi').click(); // all three "choose" messages showing
  expect(await overflow()).toBeLessThanOrEqual(0);
  await fill(page, 'hi', 'OTHER_FAMILY');
  await submitButton(page, 'hi').click(); // a rate-limit message and a countdown
  await expect(alerts(page).last()).toHaveText(messages.hi.errors.RATE_LIMITED);
  expect(await overflow()).toBeLessThanOrEqual(0);
});
