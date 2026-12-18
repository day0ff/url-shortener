import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateLinkDto } from './dto/create-link.dto';
import { CreateLinkRequestDto } from './dto/create-link-request.dto';
import { LinkCapacityException } from './link-capacity.exception';
import { Link } from './link.entity';
import { generateShortCode } from './short-code.generator';
import { RedisService } from '../redis/redis.service';
import { User } from '../users/user.entity';

@Injectable()
export class LinksService {
  private readonly logger = new Logger(LinksService.name);

  constructor(
    @InjectRepository(Link)
    private readonly linksRepository: Repository<Link>,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {}

  async create(
    userId: string,
    createLinkDto: CreateLinkRequestDto,
  ): Promise<Link> {
    const idempotencyKey = `link:create:${userId}:${createLinkDto.idempotencyKey}`;
    const idempotencyTtl = 5;
    const pending = `pending:${randomUUID()}`;
    const existingResult = await this.redisService.get(idempotencyKey);
    if (existingResult && !this.isPending(existingResult)) {
      return JSON.parse(existingResult) as Link;
    }

    const claimed = existingResult
      ? false
      : await this.redisService.setIfAbsent(
          idempotencyKey,
          pending,
          idempotencyTtl,
        );
    if (!claimed) {
      return this.waitForIdempotentResult(idempotencyKey);
    }

    let savedLink: Link;
    try {
      savedLink = await this.insertLink(userId, createLinkDto.originalUrl);
    } catch (error) {
      try {
        await this.redisService.replaceIfValue(idempotencyKey, pending, null);
      } catch (redisError) {
        this.logger.warn(
          `Unable to release idempotency key ${idempotencyKey}`,
          redisError,
        );
      }
      throw error;
    }

    try {
      await this.redisService.replaceIfValue(idempotencyKey, pending, {
        value: JSON.stringify(savedLink),
        ttlSeconds: idempotencyTtl,
      });
    } catch (error) {
      this.logger.warn(
        `Unable to store idempotency result for ${idempotencyKey}`,
        error,
      );
    }
    await this.syncCache(savedLink);
    return savedLink;
  }

  private async insertLink(userId: string, originalUrl: string): Promise<Link> {
    const limit = this.configService.get<number>('MAX_LINKS_PER_USER');
    const length = this.configService.get<number>('SHORT_CODE_LENGTH');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateShortCode(length);
      try {
        return await this.linksRepository.manager.transaction(
          'READ COMMITTED',
          async (manager) => {
            const owner = await manager.findOne(User, {
              select: { id: true },
              where: { id: userId },
              lock: { mode: 'for_no_key_update' },
            });
            if (!owner) {
              throw new NotFoundException('User not found.');
            }

            const links = manager.getRepository(Link);
            const where = { userId };
            if (limit !== undefined && (await links.countBy(where)) >= limit) {
              throw new LinkCapacityException();
            }
            const latestLink = await links.findOne({
              where,
              order: { id: 'DESC' },
            });
            const link = links.create({
              userId,
              id: (latestLink?.id ?? 0) + 1,
              code,
              originalUrl,
              expiresAt: null,
              isActive: true,
            });
            return links.save(link);
          },
        );
      } catch (error) {
        if (!this.isUniqueViolation(error)) {
          throw error;
        }
      }
    }

    throw new Error('Unable to generate a unique short code.');
  }

  private isPending(value: string): boolean {
    return value === 'pending' || value.startsWith('pending:');
  }

  private async waitForIdempotentResult(key: string): Promise<Link> {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const result = await this.redisService.get(key);
      if (result && !this.isPending(result)) {
        return JSON.parse(result) as Link;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    throw new Error('The link creation request is still in progress.');
  }

  findByUserId(userId: string): Promise<Link[]> {
    return this.linksRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
  }

  async findOwnedByCode(userId: string, code: string): Promise<Link> {
    const link = await this.linksRepository.findOne({
      where: { userId, code },
    });

    if (!link) {
      throw new NotFoundException('Link not found.');
    }

    return link;
  }

  update(
    userId: string,
    code: string,
    createLinkDto: CreateLinkDto,
  ): Promise<Link> {
    return this.updateOwnedLink(userId, code, {
      originalUrl: createLinkDto.originalUrl,
    });
  }

  deactivate(userId: string, code: string): Promise<Link> {
    return this.updateOwnedLink(userId, code, { isActive: false });
  }

  activate(userId: string, code: string): Promise<Link> {
    return this.updateOwnedLink(userId, code, { isActive: true });
  }

  async remove(userId: string, code: string): Promise<void> {
    const result = await this.linksRepository.delete({ userId, code });
    if (!result.affected) {
      throw new NotFoundException('Link not found.');
    }
    await this.clearCache(code);
  }

  private async updateOwnedLink(
    userId: string,
    code: string,
    changes: Pick<Partial<Link>, 'originalUrl' | 'isActive'>,
  ): Promise<Link> {
    const result = await this.linksRepository.update(
      { userId, code },
      changes,
      {
        returning: '*',
      },
    );
    const [link] = result.raw as Link[];
    if (!link) {
      throw new NotFoundException('Link not found.');
    }

    await this.syncCache(link);
    return link;
  }

  private async syncCache(link: Link): Promise<void> {
    if (!link.isActive) {
      await this.clearCache(link.code);
      return;
    }

    const ttl = Number(this.configService.get('REDIRECT_CACHE_TTL', 3600));
    try {
      await this.redisService.set(`link:${link.code}`, link.originalUrl, ttl);
    } catch (error) {
      this.logger.warn(`Unable to update cache for link ${link.code}`, error);
    }
  }

  private async clearCache(code: string): Promise<void> {
    try {
      await this.redisService.delete(`link:${code}`);
    } catch (error) {
      this.logger.warn(`Unable to clear cache for link ${code}`, error);
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    );
  }
}
