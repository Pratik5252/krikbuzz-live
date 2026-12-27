/**
 * Every HTTP error leaves the API in one JSON shape:
 *
 *   { statusCode, error, message, details?, code?, path, timestamp }
 *
 * `message` is always one sentence for people; `details` lists each problem
 * when there are several (the validation pipe's field messages); `code` is a
 * machine-readable reason where a library gives one (the auth guard's 401s).
 * Headers set before the throw, such as `Retry-After` or `WWW-Authenticate`,
 * are kept. A 500 never shows its cause: it is logged with its stack instead.
 */
import { STATUS_CODES } from 'node:http';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { BaseWsExceptionFilter } from '@nestjs/websockets';
import type { Request, Response } from 'express';

/** The body of every error response. */
export interface ErrorBody {
  statusCode: number;
  /** The status's reason phrase, e.g. "Not Found". */
  error: string;
  message: string;
  details?: string[];
  code?: string;
  path: string;
  timestamp: string;
}

/** Status, message and extras of a thrown value, before the request's path and time are added. */
type ErrorParts = Pick<ErrorBody, 'statusCode' | 'message' | 'details' | 'code'>;

/** What body-parser and other `http-errors` users throw: a status and whether the message is safe to show. */
interface ClientHttpError {
  status: number;
  expose?: boolean;
  type?: string;
  message: string;
}

function isClientHttpError(value: unknown): value is ClientHttpError {
  const status = (value as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}

/** Reads an `HttpException`'s status and response, whatever form the response took. */
function fromHttpException(exception: HttpException): ErrorParts {
  const statusCode = exception.getStatus();
  const response = exception.getResponse();
  if (typeof response === 'string') return { statusCode, message: response };

  const { message, errorCode } = response as { message?: unknown; errorCode?: unknown };
  const code = typeof errorCode === 'string' ? errorCode : undefined;
  if (Array.isArray(message)) {
    const details = message.filter((m): m is string => typeof m === 'string');
    return {
      statusCode,
      message: details.length === 1 ? details[0]! : 'The request is not valid.',
      details,
      ...(code && { code }),
    };
  }
  return {
    statusCode,
    message: typeof message === 'string' ? message : (STATUS_CODES[statusCode] ?? 'Request failed'),
    ...(code && { code }),
  };
}

/** Plain words for the body parser's errors, which otherwise read like "Unexpected end of JSON input". */
function bodyParserMessage(error: unknown): string | null {
  if (!isClientHttpError(error)) return null;
  if (error.type === 'entity.parse.failed') return 'The request body is not valid JSON.';
  if (error.type === 'entity.too.large') return 'The request body is too large.';
  return null;
}

/** Maps any thrown value to its status and message; anything unknown is a 500. */
export function errorParts(exception: unknown): ErrorParts {
  if (exception instanceof HttpException) {
    // Express's adapter wraps a body-parser error in an HttpException and keeps it as the cause.
    const parser = bodyParserMessage(exception.cause);
    return parser ? { statusCode: exception.getStatus(), message: parser } : fromHttpException(exception);
  }
  if (isClientHttpError(exception)) {
    return {
      statusCode: exception.status,
      message:
        bodyParserMessage(exception) ??
        (exception.expose ? exception.message : (STATUS_CODES[exception.status] ?? 'Request failed')),
    };
  }
  return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Something went wrong on our side.' };
}

/** The single error shape for every HTTP route; socket errors keep Nest's default handling. */
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpError');
  private readonly ws = new BaseWsExceptionFilter();

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      this.ws.catch(exception, host);
      return;
    }
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const parts = errorParts(exception);

    // A thrown 503 is an expected answer; only a crash is logged.
    if (parts.statusCode >= 500 && !(exception instanceof HttpException)) {
      const stack = exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(`${request.method} ${request.originalUrl} failed: ${parts.message}`, stack);
    }
    if (response.headersSent) return;

    const body: ErrorBody = {
      statusCode: parts.statusCode,
      error: STATUS_CODES[parts.statusCode] ?? 'Error',
      message: parts.message,
      ...(parts.details && { details: parts.details }),
      ...(parts.code && { code: parts.code }),
      path: request.originalUrl,
      timestamp: new Date().toISOString(),
    };
    response.status(parts.statusCode).json(body);
  }
}
