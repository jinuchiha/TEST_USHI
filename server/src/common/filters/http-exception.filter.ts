import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
  Optional,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ComplianceService } from '../../modules/compliance/compliance.service';
import { captureServerError } from '../../observability/sentry';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  constructor(@Optional() private compliance?: ComplianceService) {}

  /**
   * Guards reject before interceptors run, so refused access never reaches the compliance interceptor.
   * Record it here: every 403, and 401 only on login (a 401 elsewhere is the normal expired-token refresh).
   */
  private recordDenied(request: Request & { user?: any; complianceRecorded?: boolean }, status: number, message: string) {
    if (!this.compliance || request.complianceRecorded) return;
    const isLogin = request.path === '/api/auth/login';
    if (status !== HttpStatus.FORBIDDEN && !(status === HttpStatus.UNAUTHORIZED && isLogin)) return;
    void this.compliance.record({
      action: isLogin ? 'auth.login' : 'access.denied',
      outcome: 'denied',
      actorId: request.user?.id ?? null,
      actorRole: request.user?.role ?? null,
      actorName: request.user?.name ?? (isLogin ? String((request.body as any)?.email ?? '') : null),
      ip: request.ip ?? null,
      userAgent: request.headers['user-agent'] ?? null,
      details: { status, method: request.method, path: request.path, reason: message.slice(0, 200) },
    });
  }

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | object = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      message =
        typeof exceptionResponse === 'string'
          ? exceptionResponse
          : exceptionResponse;
    } else if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
      message = process.env.NODE_ENV === 'production' ? 'Internal server error' : exception.message;
    }

    this.recordDenied(request, status, typeof message === 'string' ? message : JSON.stringify(message));

    // Only unexpected failures go to Sentry — 4xx are client errors, not incidents.
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const user = (request as Request & { user?: { id?: string; role?: string } }).user;
      captureServerError(exception, { userId: user?.id ?? null, role: user?.role ?? null, method: request.method, path: request.path });
    }

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      ...(typeof message === 'string' ? { message } : message),
    });
  }
}
