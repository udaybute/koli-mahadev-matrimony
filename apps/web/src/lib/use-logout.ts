'use client';

import { useRef, useState } from 'react';
import { settle } from '@kmm/api-client';
import { classifyLogout } from '@/lib/account-ready';
import { sessionApi } from '@/lib/session-api';

/** The message to show, as a key in the full message tree (use with useTranslations()). */
export type LogoutProblem =
  | 'auth.mobile.network'
  | 'auth.mobile.unexpected'
  | 'errors.CSRF_FAILED'
  | 'errors.RATE_LIMITED'
  | 'errors.SERVICE_UNAVAILABLE'
  | 'errors.INTERNAL';

const SHOWN_CODES = ['RATE_LIMITED', 'SERVICE_UNAVAILABLE', 'INTERNAL'] as const;

/**
 * Ends the login session: sends the CSRF token, refreshes it once if it was stale, and counts an
 * already-ended session as logged out. `onDone` runs once the person is out. While the request
 * runs, and while the next page loads, `busy` stays true so it cannot be sent twice.
 */
export function useLogout(onDone: () => void) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<LogoutProblem | null>(null);

  async function logout() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setProblem(null);
    let leaving = false;
    try {
      const send = () => settle(sessionApi.api.POST('/api/v1/auth/logout'));
      let outcome = classifyLogout(await send());
      if (outcome.kind === 'refresh-token') {
        // The token belongs to one login session: fetch the current one and try once more.
        await sessionApi.loadSession();
        outcome = classifyLogout(await send());
      }
      switch (outcome.kind) {
        case 'done':
          sessionApi.forgetSession();
          leaving = true;
          onDone();
          return;
        case 'refresh-token':
          setProblem('errors.CSRF_FAILED');
          return;
        case 'network':
          setProblem('auth.mobile.network');
          return;
        case 'error': {
          const code = SHOWN_CODES.find((c) => c === outcome.code);
          setProblem(code ? `errors.${code}` : 'auth.mobile.unexpected');
          return;
        }
      }
    } finally {
      if (!leaving) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  return { logout, busy, problem };
}
