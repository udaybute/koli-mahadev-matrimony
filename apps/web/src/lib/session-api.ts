import { createApiClient, settle, type ApiResult } from '@kmm/api-client';

export interface SessionAccount {
  id: string;
  status: 'ACTIVE' | 'PAUSED' | 'SUSPENDED' | 'DELETION_PENDING' | 'DELETED';
  locale: 'en' | 'mr' | 'hi';
}

/**
 * The browser's connection to the API. The login cookie is HttpOnly, so the page never sees it;
 * what it holds is the CSRF token the API hands out with GET /me/session. The token belongs to
 * one login session, so it is loaded after every login and forgotten at logout.
 */
export function createSessionApi(options: { baseUrl: string; fetch?: typeof fetch }) {
  let csrfToken: string | undefined;

  const api = createApiClient({
    baseUrl: options.baseUrl,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    getCsrfToken: () => csrfToken,
  });

  /** Who is logged in, and primes the CSRF token. A 401 here just means "not logged in". */
  async function loadSession(): Promise<ApiResult<{ account: SessionAccount }>> {
    const result = await settle(api.GET('/api/v1/me/session'));
    csrfToken = result.ok ? result.data.csrfToken : undefined;
    return result.ok ? { ...result, data: { account: result.data.account } } : result;
  }

  function forgetSession(): void {
    csrfToken = undefined;
  }

  return { api, loadSession, forgetSession, hasCsrfToken: () => csrfToken !== undefined };
}

/** The one instance the screens use. The API origin is public configuration, not a secret. */
export const sessionApi = createSessionApi({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
});
