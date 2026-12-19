import type { ApiResult } from '@kmm/api-client';

/** What the account-ready screen does with the answer to "who is logged in?". */
export type ReadyState = 'ready' | 'login' | 'network' | 'error';

export function classifyReadySession(result: ApiResult<unknown>): ReadyState {
  if (result.ok) return 'ready';
  if (result.code === 'UNAUTHENTICATED' || result.code === 'SESSION_EXPIRED') return 'login';
  if (result.code === 'NETWORK') return 'network';
  return 'error';
}

export type LogoutOutcome =
  /** Logged out, or there was no session left to end: either way the person is out. */
  | { kind: 'done' }
  /** The CSRF token was stale: load the session again to get a fresh one, then retry once. */
  | { kind: 'refresh-token' }
  | { kind: 'network' }
  | { kind: 'error'; code: string };

export function classifyLogout(result: ApiResult<unknown>): LogoutOutcome {
  if (result.ok) return { kind: 'done' };
  switch (result.code) {
    case 'UNAUTHENTICATED':
    case 'SESSION_EXPIRED':
      return { kind: 'done' };
    case 'CSRF_FAILED':
      return { kind: 'refresh-token' };
    case 'NETWORK':
      return { kind: 'network' };
    default:
      return { kind: 'error', code: result.code };
  }
}
