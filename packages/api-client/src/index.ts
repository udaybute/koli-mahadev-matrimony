import createClient, { type Client, type Middleware } from 'openapi-fetch';
import { CSRF_HEADER } from '@kmm/constants';
import type { paths } from './schema.js';

export type { paths } from './schema.js';
export { settle, type ApiResult, type ApiSuccess, type ApiFailure } from './result.js';

export interface ApiClientOptions {
  /** API origin, e.g. http://localhost:4000 (paths already include /api/v1). */
  baseUrl: string;
  fetch?: typeof fetch;
  /** Returns the CSRF token attached to every state-changing request (ADR-003). */
  getCsrfToken?: () => string | undefined;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Typed client generated from the API contract. Sessions use cookies, so credentials are included. */
export type ApiClient = Client<paths>;

export function createApiClient({
  baseUrl,
  fetch: customFetch,
  getCsrfToken,
}: ApiClientOptions): ApiClient {
  const client = createClient<paths>({
    baseUrl,
    credentials: 'include',
    ...(customFetch ? { fetch: customFetch } : {}),
  });

  const csrf: Middleware = {
    onRequest({ request }) {
      const token = getCsrfToken?.();
      if (token && !SAFE_METHODS.has(request.method)) request.headers.set(CSRF_HEADER, token);
      return request;
    },
  };
  client.use(csrf);
  return client;
}
