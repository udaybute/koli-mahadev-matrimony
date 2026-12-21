import { test as base, type ConsoleMessage } from '@playwright/test';

export { expect } from '@playwright/test';

const API_ORIGIN = 'http://localhost:4000';
const SESSION_URL = '**/api/v1/me/session';

/**
 * Every page's header asks the API who is logged in. By default a test answers "nobody" (the real
 * API's answer for a visitor); a test that needs a login mocks the same URL itself, and the
 * route registered last wins.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route(SESSION_URL, (route) => {
      const req = route.request();
      const cors = {
        'access-control-allow-origin': 'http://localhost:3000',
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type,x-csrf-token,idempotency-key',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({
        status: 401,
        headers: { ...cors, 'content-type': 'application/json' },
        json: { error: { code: 'UNAUTHENTICATED', message: 'x', requestId: 'req-0' } },
      });
    });
    await use(page);
  },
});

/** True for a request that leaves the app and its own API (fonts, trackers, third parties). */
export function isOutside(url: string): boolean {
  return !(
    url.startsWith('http://localhost:3000') ||
    url.startsWith(`${API_ORIGIN}/api/v1/`) ||
    url.startsWith('data:')
  );
}

/**
 * True for a console error that is a real problem. The browser logs every 401 as an error, and a
 * visitor's header check is a 401 by design, so that one line is not a problem.
 */
export function isProblem(message: ConsoleMessage): boolean {
  return message.type() === 'error' && !message.location().url.includes('/me/session');
}
