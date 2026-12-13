import type { OtpPurposeInput } from '@kmm/validation';

/**
 * What the code-entry screen needs to know about the code that was just requested. It lives in
 * sessionStorage (this tab only, gone when the tab closes), never in the URL: a URL ends up in
 * history, referrers and server logs, and this holds a phone number.
 */
export interface PendingOtp {
  purpose: OtpPurposeInput;
  /** E.164, as the API expects it. */
  mobile: string;
  /** When the next code may be requested (epoch ms). Only a display aid: the server decides. */
  resendAvailableAt: number;
}

const KEY = 'kmm.auth.pending-otp';
/** A code lives 5 minutes; keep the screen's state a little longer than that, then forget it. */
const MAX_AGE_MS = 15 * 60 * 1000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStore(): Store | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.sessionStorage;
  } catch {
    return undefined; // storage blocked: the app still works, the next screen just starts empty
  }
}

export function savePendingOtp(value: PendingOtp, store: Store | undefined = browserStore()): void {
  try {
    store?.setItem(KEY, JSON.stringify({ ...value, savedAt: Date.now() }));
  } catch {
    /* quota or privacy mode: ignore */
  }
}

export function loadPendingOtp(
  store: Store | undefined = browserStore(),
  now: number = Date.now(),
): PendingOtp | null {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const o = v as Record<string, unknown>;
    const valid =
      (o.purpose === 'SIGNUP' || o.purpose === 'LOGIN') &&
      typeof o.mobile === 'string' &&
      /^\+91[6-9]\d{9}$/.test(o.mobile) &&
      typeof o.resendAvailableAt === 'number' &&
      typeof o.savedAt === 'number' &&
      now - o.savedAt <= MAX_AGE_MS;
    if (!valid) {
      store?.removeItem(KEY);
      return null;
    }
    return {
      purpose: o.purpose as OtpPurposeInput,
      mobile: o.mobile as string,
      resendAvailableAt: o.resendAvailableAt as number,
    };
  } catch {
    return null;
  }
}

export function clearPendingOtp(store: Store | undefined = browserStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
