import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import { ERROR_STATUS, type ErrorCode, type ErrorEnvelope } from '@kmm/validation';
import { AppError } from './app-error.js';
import { getRequestId } from './request-id.js';

const ENGLISH: Partial<Record<ErrorCode, string>> = {
  VALIDATION_FAILED: 'Request validation failed.',
  NOT_FOUND: 'Resource not found.',
  INTERNAL: 'Internal server error.',
  RATE_LIMITED: 'Too many requests.',
};

function codeForStatus(status: number): ErrorCode {
  const match = (Object.entries(ERROR_STATUS) as [ErrorCode, number][]).find(
    ([, s]) => s === status,
  );
  return match ? match[0] : status >= 500 ? 'INTERNAL' : 'BAD_REQUEST';
}

/** Maps every failure to the single error envelope. Stack traces and SQL never leave the server. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const requestId = getRequestId(req);

    let code: ErrorCode;
    let message: string;
    let details: ErrorEnvelope['error']['details'];
    let headers: Record<string, string> | undefined;

    if (exception instanceof AppError) {
      code = exception.code;
      message = exception.message;
      details = exception.details;
      headers = exception.headers;
    } else if (exception instanceof ZodError) {
      code = 'VALIDATION_FAILED';
      message = ENGLISH.VALIDATION_FAILED as string;
      details = { fields: exception.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) };
    } else if (exception instanceof HttpException) {
      code = codeForStatus(exception.getStatus());
      message = ENGLISH[code] ?? code;
    } else {
      code = 'INTERNAL';
      message = ENGLISH.INTERNAL as string;
      this.logger.error({ err: exception, requestId }, 'Unhandled exception');
    }

    if (headers) for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    const body: ErrorEnvelope = {
      error: { code, message, requestId, ...(details ? { details } : {}) },
    };
    res.status(ERROR_STATUS[code]).json(body);
  }
}
