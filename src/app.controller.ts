import { Controller, Get, NotFoundException, Render } from '@nestjs/common';
import { RedisService } from './redis/redis.service';
import { randomUUID } from 'node:crypto';

@Controller()
export class AppController {
  constructor(private readonly redisService: RedisService) {}

  @Get()
  @Render('home')
  getHome(): { title: string; idempotencyKey: string } {
    return { title: 'URL Shortener', idempotencyKey: randomUUID() };
  }

  @Get('health')
  getHealth(): { status: string } {
    this.requireNonProduction();
    return { status: 'ok' };
  }

  @Get('health/redis')
  async getRedisHealth(): Promise<{ status: string }> {
    this.requireNonProduction();
    const response = await this.redisService.ping();
    return { status: response.toLowerCase() };
  }

  private requireNonProduction(): void {
    if (process.env.NODE_ENV === 'production') {
      throw new NotFoundException();
    }
  }
}
