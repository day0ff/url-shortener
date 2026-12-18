import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Link } from './link.entity';
import { LinkCapacityException } from './link-capacity.exception';
import { LinksService } from './links.service';
import { RedisService } from '../redis/redis.service';

describe('LinksService', () => {
  let linksRepository: jest.Mocked<
    Pick<
      Repository<Link>,
      'create' | 'save' | 'findOne' | 'find' | 'update' | 'delete' | 'countBy'
    >
  >;
  let redisService: jest.Mocked<
    Pick<
      RedisService,
      'get' | 'set' | 'setIfAbsent' | 'delete' | 'replaceIfValue'
    >
  >;
  let linksService: LinksService;
  let configService: ConfigService;
  let transaction: jest.Mock;

  beforeEach(() => {
    linksRepository = {
      create: jest.fn(),
      save: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      countBy: jest.fn(),
    };
    redisService = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn(),
      setIfAbsent: jest.fn().mockResolvedValue(true),
      delete: jest.fn(),
      replaceIfValue: jest.fn(),
    };
    configService = new ConfigService({ REDIRECT_CACHE_TTL: 3600 });
    const manager = {
      findOne: jest.fn().mockResolvedValue({ id: 'user-id' }),
      getRepository: () => linksRepository,
    };
    transaction = jest
      .fn()
      .mockImplementation(
        (_isolation: string, callback: (tx: typeof manager) => Promise<Link>) =>
          callback(manager),
      );
    linksService = new LinksService(
      {
        ...linksRepository,
        manager: { transaction },
      } as unknown as Repository<Link>,
      redisService as RedisService,
      configService,
    );
  });

  it('creates a link owned by the authenticated user', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      originalUrl: 'https://example.com/page',
      isActive: true,
    } as Link;
    let createdInput: Partial<Link> | undefined;
    linksRepository.findOne.mockResolvedValue(null);
    linksRepository.create.mockImplementation((input: Partial<Link>) => {
      createdInput = input;
      return link;
    });
    linksRepository.save.mockResolvedValue(link);

    const result = await linksService.create('user-id', {
      originalUrl: 'https://example.com/page',
      idempotencyKey: '11111111-1111-4111-8111-111111111111',
    });

    expect(result).toBe(link);
    expect(createdInput?.userId).toBe('user-id');
    expect(createdInput?.id).toBe(1);
    expect(createdInput?.code).toMatch(/^[a-zA-Z0-9]{16}$/);
    expect(createdInput?.originalUrl).toBe('https://example.com/page');
    expect(createdInput?.expiresAt).toBeNull();
    expect(createdInput?.isActive).toBe(true);
    expect(redisService.set).toHaveBeenCalledWith(
      'link:a8Kx92B7Lm4Qp9Xz',
      'https://example.com/page',
      3600,
    );
  });

  it('retries when the generated code collides', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'secondCode123456',
      originalUrl: 'https://example.com/page',
      isActive: true,
    } as Link;
    linksRepository.findOne.mockResolvedValue(null);
    linksRepository.create.mockImplementation(
      (input: Partial<Link>) => input as Link,
    );
    linksRepository.save
      .mockRejectedValueOnce({ code: '23505' })
      .mockResolvedValueOnce(link);

    const result = await linksService.create('user-id', {
      originalUrl: 'https://example.com/page',
      idempotencyKey: '22222222-2222-4222-8222-222222222222',
    });

    expect(result).toBe(link);
    expect(linksRepository.save).toHaveBeenCalledTimes(2);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(redisService.set).toHaveBeenCalledTimes(1);
    expect(redisService.replaceIfValue).toHaveBeenCalledTimes(1);
  });

  it('lists only links for the requested user', async () => {
    const links = [{ userId: 'user-id', id: 1 } as Link];
    linksRepository.find.mockResolvedValue(links);

    await expect(linksService.findByUserId('user-id')).resolves.toBe(links);
    expect(linksRepository.find).toHaveBeenCalledWith({
      where: { userId: 'user-id' },
      order: { createdAt: 'DESC' },
    });
  });

  it('deactivates an owned link without deleting it', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      isActive: false,
    } as Link;
    linksRepository.update.mockResolvedValue({
      raw: [link],
      generatedMaps: [],
    });

    const result = await linksService.deactivate('user-id', 'a8Kx92B7Lm4Qp9Xz');

    expect(result).toBe(link);
    expect(link.isActive).toBe(false);
    expect(linksRepository.update).toHaveBeenCalledWith(
      { userId: 'user-id', code: 'a8Kx92B7Lm4Qp9Xz' },
      { isActive: false },
      { returning: '*' },
    );
    expect(redisService.delete).toHaveBeenCalledWith('link:a8Kx92B7Lm4Qp9Xz');
  });

  it('activates an owned link', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      originalUrl: 'https://example.com/restored',
      isActive: true,
    } as Link;
    linksRepository.update.mockResolvedValue({
      raw: [link],
      generatedMaps: [],
    });

    const result = await linksService.activate('user-id', 'a8Kx92B7Lm4Qp9Xz');

    expect(result).toBe(link);
    expect(link.isActive).toBe(true);
    expect(linksRepository.update).toHaveBeenCalledWith(
      { userId: 'user-id', code: 'a8Kx92B7Lm4Qp9Xz' },
      { isActive: true },
      { returning: '*' },
    );
    expect(redisService.set).toHaveBeenCalledWith(
      'link:a8Kx92B7Lm4Qp9Xz',
      'https://example.com/restored',
      3600,
    );
  });

  it('updates the cache after editing an owned link', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      originalUrl: 'https://example.com/updated',
      isActive: true,
    } as Link;
    linksRepository.update.mockResolvedValue({
      raw: [link],
      generatedMaps: [],
    });

    await linksService.update('user-id', 'a8Kx92B7Lm4Qp9Xz', {
      originalUrl: 'https://example.com/updated',
    });

    expect(redisService.set).toHaveBeenCalledWith(
      'link:a8Kx92B7Lm4Qp9Xz',
      'https://example.com/updated',
      3600,
    );
  });

  it('permanently deletes an owned link', async () => {
    linksRepository.delete.mockResolvedValue({ raw: [], affected: 1 });

    await linksService.remove('user-id', 'a8Kx92B7Lm4Qp9Xz');

    expect(linksRepository.delete).toHaveBeenCalledWith({
      userId: 'user-id',
      code: 'a8Kx92B7Lm4Qp9Xz',
    });
    expect(redisService.delete).toHaveBeenCalledWith('link:a8Kx92B7Lm4Qp9Xz');
  });

  it('does not fail when Redis cannot update after saving', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      originalUrl: 'https://example.com/page',
      isActive: true,
    } as Link;
    linksRepository.findOne.mockResolvedValue(null);
    linksRepository.create.mockReturnValue(link);
    linksRepository.save.mockResolvedValue(link);
    redisService.set.mockRejectedValue(new Error('Redis unavailable'));
    redisService.replaceIfValue.mockRejectedValue(
      new Error('Redis unavailable'),
    );

    await expect(
      linksService.create('user-id', {
        originalUrl: 'https://example.com/page',
        idempotencyKey: '33333333-3333-4333-8333-333333333333',
      }),
    ).resolves.toBe(link);
    expect(linksRepository.save).toHaveBeenCalledWith(link);
  });

  it('returns the original result for a repeated idempotency key', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      originalUrl: 'https://example.com/page',
      isActive: true,
    } as Link;
    const key = '44444444-4444-4444-8444-444444444444';
    linksRepository.findOne.mockResolvedValue(null);
    linksRepository.create.mockReturnValue(link);
    linksRepository.save.mockResolvedValue(link);
    redisService.get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(JSON.stringify(link));

    const first = await linksService.create('user-id', {
      originalUrl: 'https://example.com/page',
      idempotencyKey: key,
    });
    jest.spyOn(configService, 'get').mockReturnValue(1);
    linksRepository.countBy.mockResolvedValue(1);
    const second = await linksService.create('user-id', {
      originalUrl: 'https://example.com/page',
      idempotencyKey: key,
    });

    expect(first).toBe(link);
    expect(second).toEqual(link);
    expect(linksRepository.save).toHaveBeenCalledTimes(1);
    expect(linksRepository.countBy).not.toHaveBeenCalled();
  });

  it('releases the claimed idempotency key on quota rejection', async () => {
    jest.spyOn(configService, 'get').mockReturnValue(4);
    linksRepository.countBy.mockResolvedValue(4);

    await expect(
      linksService.create('user-id', {
        originalUrl: 'https://example.com/page',
        idempotencyKey: 'over-capacity',
      }),
    ).rejects.toBeInstanceOf(LinkCapacityException);

    expect(linksRepository.countBy).toHaveBeenCalledWith({ userId: 'user-id' });
    expect(linksRepository.save).not.toHaveBeenCalled();
    const [key, pending, ttl] = redisService.setIfAbsent.mock.calls[0];
    expect(key).toBe('link:create:user-id:over-capacity');
    expect(pending).toMatch(/^pending:/);
    expect(ttl).toBe(5);
    expect(redisService.replaceIfValue).toHaveBeenCalledWith(
      key,
      pending,
      null,
    );
    expect(redisService.set).not.toHaveBeenCalled();
  });
});
