import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { messages } from '@kmm/i18n';

/**
 * The eligibility screen against a MOCKED API (page.route). It proves what the screen does with
 * each answer from the server; the real cookie and database behaviour is checked in
 * real-api.spec.ts.
 */

const LOCALES = ['en', 'mr', 'hi'] as const;
type Locale = (typeof LOCALES)[number];
const API = 'http://localhost:4000';
const ELIGIBILITY = `${API}/api/v1/auth/signup/eligibility`;

const cors = {
  'access-control-allow-origin': 'http://localhost:3000',
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': 'content-type,x-csrf-token',
  'access-control-expose-headers': 'Retry-After',
};

async function mock(
  page: Page,
  answer: (route: Route) => Promise<void> | void,
): Promise<{ bodies: unknown[] }> {
  const seen = { bodies: [] as unknown[] };
  await page.route(ELIGIBILITY, async (route) => {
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
const accepted = json(200, { data: { next: 'COMPLETE' } });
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

type Q = 'age' | 'community';
const group = (page: Page, locale: Locale, q: Q): Locator =>
  page.getByRole('group', { name: messages[locale].auth.eligibility[q].legend });
/** The radio inputs are visually hidden, so a person (and the test) taps the labelled choice. */
const pick = (page: Page, locale: Locale, q: Q, c: 'yes' | 'no') =>
  group(page, locale, q).getByText(messages[locale].auth.eligibility[c], { exact: true }).click();
const radio = (page: Page, locale: Locale, q: Q, c: 'yes' | 'no') =>
  group(page, locale, q).getByRole('radio', {
    name: messages[locale].auth.eligibility[c],
    exact: true,
  });
const continueButton = (page: Page, locale: Locale) =>
  page.getByRole('button', { name: messages[locale].auth.eligibility.submit, exact: true });
const alerts = (page: Page) => page.locator('form').getByRole('alert');

for (const locale of LOCALES) {
  const m = messages[locale].auth;
  const e = messages[locale].errors;

  test.describe(`eligibility in ${locale}`, () => {
    test('shows the right words, two unanswered questions, and has no stray requests or errors', async ({
      page,
    }) => {
      const external: string[] = [];
      const errors: string[] = [];
      page.on('request', (r) => {
        const u = r.url();
        if (!u.startsWith('http://localhost:3000') && !u.startsWith('data:')) external.push(u);
      });
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (c) => c.type() === 'error' && errors.push(c.text()));

      await page.goto(`/${locale}/register/eligibility`);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(m.eligibility.title);
      await expect(page).toHaveTitle(new RegExp(m.eligibility.title));
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      for (const q of ['age', 'community'] as const) {
        await expect(group(page, locale, q)).toBeVisible();
        await expect(radio(page, locale, q, 'yes')).not.toBeChecked();
        await expect(radio(page, locale, q, 'no')).not.toBeChecked(); // nothing is pre-selected
      }
      await expect(continueButton(page, locale)).toBeEnabled();
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('unanswered questions are named on the page, focus moves to the first, and nothing is sent', async ({
      page,
    }) => {
      const seen = await mock(page, accepted);
      await page.goto(`/${locale}/register/eligibility`);

      await continueButton(page, locale).click();
      await expect(alerts(page)).toHaveCount(2);
      await expect(alerts(page).first()).toHaveText(m.eligibility.required);
      await expect(group(page, locale, 'age')).toHaveAttribute('aria-invalid', 'true');
      await expect(radio(page, locale, 'age', 'yes')).toBeFocused();

      await pick(page, locale, 'age', 'yes');
      await expect(alerts(page)).toHaveCount(1); // answering clears that question's message
      await expect(group(page, locale, 'community')).toHaveAttribute('aria-invalid', 'true');

      await continueButton(page, locale).click();
      await expect(radio(page, locale, 'community', 'yes')).toBeFocused();
      expect(seen.bodies).toEqual([]);
    });

    test('two Yes answers are sent once and lead to the consent page', async ({ page }) => {
      const seen = await mock(page, accepted);
      await page.goto(`/${locale}/register/eligibility`);
      await pick(page, locale, 'age', 'yes');
      await pick(page, locale, 'community', 'yes');
      await continueButton(page, locale).click();

      await page.waitForURL(`**/${locale}/register/consent`);
      expect(seen.bodies).toEqual([{ isAdult: true, isKoliMahadevMember: true }]);
    });

    test.describe('a No ends the signup', () => {
      for (const [age, community] of [
        ['no', 'yes'],
        ['yes', 'no'],
        ['no', 'no'],
      ] as const) {
        test(`age ${age}, community ${community}: the answer is sent so the server ends it, and the person is told`, async ({
          page,
        }) => {
          const seen = await mock(page, fail(422, 'ELIGIBILITY_NOT_MET'));
          await page.goto(`/${locale}/register/eligibility`);
          await pick(page, locale, 'age', age);
          await pick(page, locale, 'community', community);
          await continueButton(page, locale).click();

          await expect(page.getByRole('heading', { level: 1 })).toHaveText(
            m.eligibility.ended.title,
          );
          await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
          await expect(page.getByText(e.ELIGIBILITY_NOT_MET)).toBeVisible();
          await expect(page.getByText(m.eligibility.ended.kept)).toBeVisible();
          await expect(page.getByRole('radio')).toHaveCount(0); // no way to retry on this screen
          expect(seen.bodies).toEqual([
            { isAdult: age === 'yes', isKoliMahadevMember: community === 'yes' },
          ]);
          await expect(page).toHaveURL(new RegExp(`/${locale}/register/eligibility$`));

          await page.getByRole('link', { name: m.eligibility.ended.home }).click();
          await page.waitForURL(new RegExp(`/${locale}/?$`));
        });
      }
    });

    test.describe('no signup session', () => {
      for (const [code, status] of [
        ['UNAUTHENTICATED', 401],
        ['SESSION_EXPIRED', 401],
      ] as const) {
        test(`${code}: explains and leads back to the start`, async ({ page }) => {
          await mock(page, fail(status, code));
          await page.goto(`/${locale}/register/eligibility`);
          await pick(page, locale, 'age', 'yes');
          await pick(page, locale, 'community', 'yes');
          await continueButton(page, locale).click();

          await expect(page.getByRole('heading', { level: 1 })).toHaveText(
            m.eligibility.sessionEnded.title,
          );
          await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
          await expect(page.getByText(m.eligibility.sessionEnded.body)).toBeVisible();
          await page.getByRole('link', { name: m.eligibility.sessionEnded.restart }).click();
          await page.waitForURL(`**/${locale}/register`);
        });
      }
    });

    test('rate limiting shows the message and a countdown, keeps the answers, then lets the person try again', async ({
      page,
    }) => {
      await mock(page, fail(429, 'RATE_LIMITED', { retryAfterSeconds: 2 }, { 'Retry-After': '2' }));
      await page.goto(`/${locale}/register/eligibility`);
      await pick(page, locale, 'age', 'yes');
      await pick(page, locale, 'community', 'yes');
      await continueButton(page, locale).click();

      await expect(alerts(page).first()).toHaveText(e.RATE_LIMITED);
      await expect(page.getByRole('button', { name: /\d/ })).toBeDisabled();
      await expect(continueButton(page, locale)).toBeEnabled({ timeout: 6000 });
      await expect(radio(page, locale, 'age', 'yes')).toBeChecked();
      await expect(radio(page, locale, 'community', 'yes')).toBeChecked();
    });

    test('network trouble, server errors and the unexpected show a message and keep the answers', async ({
      page,
    }) => {
      await page.goto(`/${locale}/register/eligibility`);
      await pick(page, locale, 'age', 'yes');
      await pick(page, locale, 'community', 'yes');

      for (const [answer, text] of [
        [(r: Route) => r.abort('connectionrefused'), m.mobile.network],
        [fail(503, 'SERVICE_UNAVAILABLE'), e.SERVICE_UNAVAILABLE],
        [fail(422, 'VALIDATION_FAILED'), m.mobile.unexpected],
        [json(500, { oops: true }), m.mobile.unexpected],
      ] as const) {
        await page.unroute(ELIGIBILITY);
        await mock(page, answer);
        await continueButton(page, locale).click();
        await expect(alerts(page).first()).toHaveText(text);
        await expect(radio(page, locale, 'age', 'yes')).toBeChecked();
        await expect(radio(page, locale, 'community', 'yes')).toBeChecked();
        await expect(continueButton(page, locale)).toBeEnabled();
      }
    });

    test('pressing Continue twice quickly sends only one request', async ({ page }) => {
      const seen = await mock(page, async (route) => {
        await new Promise((r) => setTimeout(r, 500)); // keep the first request in flight
        return accepted(route);
      });
      await page.goto(`/${locale}/register/eligibility`);
      await pick(page, locale, 'age', 'yes');
      await pick(page, locale, 'community', 'yes');
      // Two submits in the same tick: nothing can re-render between them.
      await continueButton(page, locale).evaluate((el) => {
        const form = el.closest('form')!;
        form.requestSubmit();
        form.requestSubmit();
      });
      await page.waitForURL(`**/${locale}/register/consent`);
      expect(seen.bodies).toHaveLength(1);
    });
  });
}

test('the keyboard can answer both questions and continue', async ({ page }) => {
  const seen = await mock(page, accepted);
  await page.goto('/en/register/eligibility');

  await radio(page, 'en', 'age', 'yes').focus();
  await page.keyboard.press('Space'); // Yes
  await page.keyboard.press('ArrowRight'); // moves within the group to No
  await expect(radio(page, 'en', 'age', 'no')).toBeChecked();
  await page.keyboard.press('ArrowLeft');
  await expect(radio(page, 'en', 'age', 'yes')).toBeChecked();

  await page.keyboard.press('Tab'); // leaves the group for the next question
  await expect(radio(page, 'en', 'community', 'yes')).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(continueButton(page, 'en')).toBeFocused();
  await page.keyboard.press('Enter');

  await page.waitForURL('**/en/register/consent');
  expect(seen.bodies).toEqual([{ isAdult: true, isKoliMahadevMember: true }]);
});

test('a visible focus ring shows which choice the keyboard is on', async ({ page }) => {
  await page.goto('/en/register/eligibility');
  await radio(page, 'en', 'age', 'yes').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  const outline = await group(page, 'en', 'age')
    .getByText('No', { exact: true })
    .evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
});

test('the page never scrolls sideways, even at 320 px with the longest (Hindi) text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mock(page, fail(429, 'RATE_LIMITED', { retryAfterSeconds: 30 }));
  await page.goto('/hi/register/eligibility');
  await continueButton(page, 'hi').click(); // both "choose" messages showing
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);
  await pick(page, 'hi', 'age', 'yes');
  await pick(page, 'hi', 'community', 'yes');
  await continueButton(page, 'hi').click(); // a rate-limit message and a countdown
  await expect(alerts(page).last()).toHaveText(messages.hi.errors.RATE_LIMITED);
  expect(await overflow()).toBeLessThanOrEqual(0);
});
