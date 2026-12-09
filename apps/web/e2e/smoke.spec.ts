import { expect, test } from '@playwright/test';
import { messages } from '@kmm/i18n';

const LOCALES = ['en', 'mr', 'hi'] as const;

for (const locale of LOCALES) {
  test(`home page renders in ${locale} with the right language and no external requests`, async ({
    page,
  }) => {
    const external: string[] = [];
    const errors: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('http://localhost:3000')) external.push(r.url());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.goto(`/${locale}`);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages[locale].home.title);
    await expect(page).toHaveTitle(new RegExp(messages[locale].brand.name));
    expect(external, 'fonts and assets must be self-hosted').toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('the root path redirects to a locale-prefixed URL', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/(en|mr|hi)$/);
});

test('the language switcher keeps the page and changes the language', async ({ page }) => {
  await page.goto('/en');
  const nav = page.getByRole('navigation', { name: messages.en.nav.language });
  await nav.getByRole('link', { name: 'मराठी' }).click();
  await expect(page).toHaveURL(/\/mr$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.mr.home.title);
  await expect(page.getByRole('link', { name: 'मराठी' })).toHaveAttribute('aria-current', 'true');
});

for (const locale of LOCALES) {
  test(`unknown pages show the localized 404 in ${locale}`, async ({ page }) => {
    const res = await page.goto(`/${locale}/no-such-page`);
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      messages[locale].pages.notFoundTitle,
    );
  });
}

test('Marathi text uses the self-hosted Devanagari font', async ({ page }) => {
  await page.goto('/mr');
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
  );
  expect(loaded.join(' ')).toMatch(/Noto Sans Devanagari/);
});

test('security headers are present', async ({ request }) => {
  const res = await request.get('/en');
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(res.headers()['x-frame-options']).toBe('DENY');
  expect(res.headers()['x-powered-by']).toBeUndefined();
});
