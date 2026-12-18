import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { AuthService } from './auth.service';

@Injectable()
export class SessionMiddleware implements NestMiddleware {
  constructor(private readonly authService: AuthService) {}

  async use(req: Request, res: Response, next: NextFunction) {
    const sessionId = this.authService.getSessionId(req.headers.cookie);
    const user = sessionId
      ? await this.authService
          .getUserFromSession(sessionId)
          .catch((error: unknown) => {
            if (/^\/dashboard\/?$/i.test(req.path)) {
              return null;
            }
            throw error;
          })
      : null;

    (req as any).user = user;

    res.locals.user = user;

    next();
  }
}
