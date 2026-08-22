import { Controller, Get, Render } from '@nestjs/common';
import { AppService } from './app.service';
import { RedisService } from './redis/redis.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly redisService: RedisService,
  ) {}

  @Get()
  @Render('home')
  getHome(): { title: string } {
    return { title: 'URL Shortener' };
  }

  @Get('health')
  getHealth(): { status: string } {
    return { status: 'ok' };
  }

  @Get('health/redis')
  async getRedisHealth(): Promise<{ status: string }> {
    const response = await this.redisService.ping();
    return { status: response.toLowerCase() };
  }
}
