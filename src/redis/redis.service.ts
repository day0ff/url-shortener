import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor(private readonly configService: ConfigService) {
    this.client = new Redis({
      host: this.configService.get<string>('REDIS_HOST', 'localhost'),
      port: this.configService.get<number>('REDIS_PORT', 6379),
      password: this.configService.get<string>('REDIS_PASSWORD') || undefined,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
  }

  async ping(): Promise<string> {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }

    return this.client.ping();
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async setIfAbsent(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    const result = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  async delete(key: string): Promise<void> {
    await this.client.del(key);
  }

  async reserveRateLimit(
    key: string,
    limit: number,
    ttlSeconds: number,
  ): Promise<boolean> {
    const result = await this.client.eval(
      `local count = tonumber(redis.call('GET', KEYS[1]) or '0')
       if count >= tonumber(ARGV[1]) then return 0 end
       if count == 0 then
         redis.call('SET', KEYS[1], 1, 'EX', ARGV[2])
       else
         redis.call('INCR', KEYS[1])
       end
       return 1`,
      1,
      key,
      limit,
      ttlSeconds,
    );
    return result === 1;
  }

  async releaseRateLimit(key: string): Promise<void> {
    await this.client.eval(
      `local count = tonumber(redis.call('GET', KEYS[1]) or '0')
       if count > 0 then redis.call('DECR', KEYS[1]) end`,
      1,
      key,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status !== 'end') {
      await this.client.quit();
    }
  }
}
