import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response, Request } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<
      Omit<Request, 'route'> & { route?: { path: string } }
    >();

    const status: HttpStatus =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    if (
      status === HttpStatus.UNAUTHORIZED &&
      (request.method === 'GET' || request.method === 'HEAD') &&
      request.route?.path === '/links'
    ) {
      return response.redirect(HttpStatus.FOUND, '/');
    }

    if (status === HttpStatus.NOT_FOUND) {
      return response
        .status(HttpStatus.NOT_FOUND)
        .render('404', { url: request.url });
    }

    return response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
