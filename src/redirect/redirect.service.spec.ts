import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { Link } from '../links/link.entity';
import { RedisService } from '../redis/redis.service';
import type { CacheLookup } from '../statistics/statistics.types';
import { RedirectService } from './redirect.service';

describe('RedirectService', () => {
  let linksRepository: jest.Mocked<Pick<Repository<Link>, 'findOne'>>;
  let redisService: jest.Mocked<Pick<RedisService, 'get' | 'set'>>;
  let redirectService: RedirectService;

  beforeEach(() => {
    linksRepository = { findOne: jest.fn() };
    redisService = { get: jest.fn(), set: jest.fn() };
    const configService = {
      get: jest.fn().mockReturnValue(3600),
    } as unknown as ConfigService;
    redirectService = new RedirectService(
      linksRepository as Repository<Link>,
      redisService as RedisService,
      configService,
    );
  });

  it('returns the cached destination without querying PostgreSQL', async () => {
    redisService.get.mockResolvedValue('https://example.com/cached');

    const observation: { lookup?: CacheLookup } = {};
    await expect(
      redirectService.getDestination('cached-code', observation),
    ).resolves.toBe('https://example.com/cached');
    expect(observation.lookup).toBe('cacheHits');
    expect(linksRepository.findOne).not.toHaveBeenCalled();
  });

  it('loads a cache miss from PostgreSQL and populates Redis', async () => {
    const link = {
      code: 'database-code',
      originalUrl: 'https://example.com/database',
      isActive: true,
      expiresAt: null,
    } as Link;
    redisService.get.mockResolvedValue(null);
    linksRepository.findOne.mockResolvedValue(link);

    const observation: { lookup?: CacheLookup } = {};
    await expect(
      redirectService.getDestination('database-code', observation),
    ).resolves.toBe('https://example.com/database');
    expect(observation.lookup).toBe('cacheMisses');
    expect(redisService.set).toHaveBeenCalledWith(
      'link:database-code',
      'https://example.com/database',
      3600,
    );
  });

  it.each([
    ['inactive', { isActive: false, expiresAt: null }],
    ['expired', { isActive: true, expiresAt: new Date(Date.now() - 1000) }],
    ['missing', null],
  ])('rejects %s links', async (_label, link) => {
    redisService.get.mockResolvedValue(null);
    linksRepository.findOne.mockResolvedValue(link as Link | null);

    await expect(
      redirectService.getDestination('missing-code'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(redisService.set).not.toHaveBeenCalled();
  });
});
