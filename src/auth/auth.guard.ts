import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { User } from '../users/user.entity';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const sessionId = this.authService.getSessionId(request.headers.cookie);
    const user = sessionId
      ? await this.authService.getUserFromSession(sessionId)
      : null;

    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }

    (request as Request & { user: User }).user = user;
    return true;
  }
}
