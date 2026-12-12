import type { Request } from 'express';
import { getRequestId } from '../../../common/request-id.js';
import type { ClientContext } from '../domain/client-context.js';

/** Who and what is calling, for sessions and the audit log. Never carries a secret. */
export function contextOf(req: Request): ClientContext {
  return { ip: req.ip, userAgent: req.headers['user-agent'], requestId: getRequestId(req) };
}
