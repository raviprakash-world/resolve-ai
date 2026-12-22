import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiError } from '@resolveai/shared';
import type { Response } from 'express';
import { currentRequestId } from './request-id.js';

/** Turns every error into the shared error body. Unexpected errors never leak their message. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const known = exception instanceof HttpException;
    const status = known ? exception.getStatus() : 500;
    if (status >= 500) {
      this.logger.error(
        exception instanceof Error ? (exception.stack ?? exception.message) : exception,
      );
    }
    if (res.headersSent) return res.end();

    // Services add a specific code when the web app must react to it.
    const response = known ? exception.getResponse() : {};
    const { code, details } = (typeof response === 'object' ? response : {}) as {
      code?: string;
      details?: string[];
    };
    const body: ApiError = {
      error: {
        code: code ?? HttpStatus[status] ?? 'ERROR',
        message: known ? exception.message : 'Something went wrong on our side',
        details,
        requestId: currentRequestId() ?? '',
      },
    };
    res.status(status).json(body);
  }
}
