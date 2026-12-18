import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class AuthRateLimitService {
  private readonly logger = new Logger(AuthRateLimitService.name);

  constructor(private readonly redisService: RedisService) {}

  async reserve(
    scope: 'login-ip' | 'register-ip' | 'login-account',
    identity: string,
    limit: number,
    windowSeconds: number,
    response: Response,
  ): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const window = Math.floor(now / windowSeconds);
    const retryAfter = windowSeconds - (now % windowSeconds);
    const digest = createHash('sha256').update(identity).digest('hex');
    const key = `auth-rate:${scope}:${digest}:${window}`;

    if (!(await this.redisService.reserveRateLimit(key, limit, retryAfter))) {
      response.setHeader('Retry-After', retryAfter);
      throw new HttpException(
        'Too many requests.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return key;
  }

  async release(key: string): Promise<void> {
    try {
      await this.redisService.releaseRateLimit(key);
    } catch (error) {
      this.logger.warn('Unable to release a login attempt reservation.', error);
    }
  }
}
