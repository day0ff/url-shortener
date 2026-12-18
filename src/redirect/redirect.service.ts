import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Link } from '../links/link.entity';
import { RedisService } from '../redis/redis.service';

import type { CacheLookup } from '../statistics/statistics.types';

@Injectable()
export class RedirectService {
  constructor(
    @InjectRepository(Link)
    private readonly linksRepository: Repository<Link>,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {}

  async getDestination(
    code: string,
    observation?: { lookup?: CacheLookup },
  ): Promise<string> {
    const cacheKey = `link:${code}`;
    const cachedUrl = await this.redisService.get(cacheKey);

    if (observation) {
      observation.lookup = cachedUrl ? 'cacheHits' : 'cacheMisses';
    }

    if (cachedUrl) {
      return cachedUrl;
    }

    const link = await this.linksRepository.findOne({ where: { code } });
    if (!link || !link.isActive || this.isExpired(link.expiresAt)) {
      throw new NotFoundException('Link not found.');
    }

    const ttl = Number(this.configService.get('REDIRECT_CACHE_TTL', 3600));
    await this.redisService.set(cacheKey, link.originalUrl, ttl);
    return link.originalUrl;
  }

  private isExpired(expiresAt: Date | null): boolean {
    return expiresAt !== null && expiresAt.getTime() <= Date.now();
  }
}
