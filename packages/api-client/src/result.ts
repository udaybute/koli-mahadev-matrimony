/**
 * Turns an openapi-fetch call into one plain shape the screens can switch on, so every screen
 * handles "wrong code", "slow down" and "the network is down" the same way.
 */

export interface ApiSuccess<T> {
  ok: true;
  status: number;
  data: T;
}

export interface ApiFailure {
  ok: false;
  status: number;
  /** An API error code (OTP_INVALID, CSRF_FAILED, ...), or NETWORK / UNEXPECTED. */
  code: string;
  requestId?: string;
  /** From the error details or the Retry-After header, when the server asked the caller to wait. */
  retryAfterSeconds?: number;
  /** Per-field validation problems: { path, code, params? }. */
  fields?: { path: string; code: string; params?: Record<string, string | number | boolean> }[];
  /** Details the screen may need, e.g. attemptsLeft. Never shown raw. */
  details?: Record<string, unknown>;
}

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

interface RawResult {
  data?: unknown;
  error?: unknown;
  response: Response;
}
type Unwrap<D> = Exclude<D, undefined> extends { data: infer T } ? T : never;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function retryAfter(details: Record<string, unknown> | undefined, response: Response) {
  const fromDetails = details?.retryAfterSeconds;
  if (typeof fromDetails === 'number' && Number.isFinite(fromDetails) && fromDetails >= 0) {
    return Math.ceil(fromDetails);
  }
  const header = Number(response.headers.get('retry-after'));
  return Number.isFinite(header) && header > 0 ? Math.ceil(header) : undefined;
}

/** Never throws. A dropped connection or an unreadable reply becomes a failure value. */
export async function settle<R extends RawResult>(
  call: Promise<R>,
): Promise<ApiResult<Unwrap<R['data']>>> {
  let raw: R;
  try {
    raw = await call;
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }
  const { data, error, response } = raw;
  if (response.ok && isObject(data) && 'data' in data) {
    return { ok: true, status: response.status, data: data.data as Unwrap<R['data']> };
  }
  const envelope = isObject(error) && isObject(error.error) ? error.error : undefined;
  if (!envelope || typeof envelope.code !== 'string') {
    // A proxy error page, a 502, an empty body: nothing we can show specifically.
    return { ok: false, status: response.status, code: 'UNEXPECTED' };
  }
  const details = isObject(envelope.details) ? envelope.details : undefined;
  const failure: ApiFailure = { ok: false, status: response.status, code: envelope.code };
  if (typeof envelope.requestId === 'string') failure.requestId = envelope.requestId;
  const wait = retryAfter(details, response);
  if (wait !== undefined) failure.retryAfterSeconds = wait;
  if (Array.isArray(details?.fields)) failure.fields = details.fields as ApiFailure['fields'] & [];
  if (details) failure.details = details;
  return failure;
}
