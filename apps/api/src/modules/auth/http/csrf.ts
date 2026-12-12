import { timingSafeEqual } from 'node:crypto';

/** Methods that must not change anything, so they need no CSRF proof. */
export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const CSRF_HEADER = 'x-csrf-token';

function originOf(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined; // includes the literal "null" a sandboxed or cross-origin redirect sends
  }
}

/**
 * Which browser page sent this request? Origin is authoritative; Referer is the fallback.
 * A request with neither (curl, server-to-server) is not a browser cross-site request, so it
 * passes here, but it still needs the CSRF token. A request that names any other origin, or one
 * that cannot be parsed, is refused.
 */
export function isAllowedOrigin(
  headers: { origin?: string | undefined; referer?: string | undefined },
  allowedOrigin: string,
): boolean {
  const allowed = originOf(allowedOrigin);
  const claimed = headers.origin ?? headers.referer;
  if (claimed === undefined) return true;
  const origin = originOf(claimed);
  return origin !== undefined && origin === allowed;
}

/** Constant-time comparison of the supplied header with the expected token. */
export function csrfTokenMatches(supplied: string | undefined, expected: string): boolean {
  if (!supplied) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
