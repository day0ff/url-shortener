import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateLinkDto } from './dto/create-link.dto';
import { CreateLinkRequestDto } from './dto/create-link-request.dto';
import { Link } from './link.entity';
import { generateShortCode } from './short-code.generator';
import { RedisService } from '../redis/redis.service';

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
    const existingResult = await this.redisService.get(idempotencyKey);
    if (existingResult && existingResult !== 'pending') {
      return JSON.parse(existingResult) as Link;
    }

    const claimed = existingResult
      ? false
      : await this.redisService.setIfAbsent(
          idempotencyKey,
          'pending',
          idempotencyTtl,
        );
    if (!claimed) {
      return this.waitForIdempotentResult(idempotencyKey);
    }

    const nextId = await this.getNextId(userId);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const link = this.linksRepository.create({
        userId,
        id: nextId,
        code: generateShortCode(),
        originalUrl: createLinkDto.originalUrl,
        expiresAt: null,
        isActive: true,
      });

      try {
        const savedLink = await this.linksRepository.save(link);
        await this.syncCache(savedLink);
        try {
          await this.redisService.set(
            idempotencyKey,
            JSON.stringify(savedLink),
            idempotencyTtl,
          );
        } catch (error) {
          this.logger.warn(
            `Unable to store idempotency result for ${idempotencyKey}`,
            error,
          );
        }
        return savedLink;
      } catch (error) {
        if (!this.isUniqueViolation(error)) {
          await this.clearCache(idempotencyKey);
          throw error;
        }
      }
    }

    await this.clearCache(idempotencyKey);
    throw new Error('Unable to generate a unique short code.');
  }

  private async waitForIdempotentResult(key: string): Promise<Link> {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const result = await this.redisService.get(key);
      if (result && result !== 'pending') {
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

  async update(
    userId: string,
    code: string,
    createLinkDto: CreateLinkDto,
  ): Promise<Link> {
    const link = await this.findOwnedByCode(userId, code);
    link.originalUrl = createLinkDto.originalUrl;
    const savedLink = await this.linksRepository.save(link);
    await this.syncCache(savedLink);
    return savedLink;
  }

  async deactivate(userId: string, code: string): Promise<Link> {
    const link = await this.findOwnedByCode(userId, code);
    link.isActive = false;
    const savedLink = await this.linksRepository.save(link);
    await this.clearCache(savedLink.code);
    return savedLink;
  }

  async activate(userId: string, code: string): Promise<Link> {
    const link = await this.findOwnedByCode(userId, code);
    link.isActive = true;
    const savedLink = await this.linksRepository.save(link);
    await this.syncCache(savedLink);
    return savedLink;
  }

  async remove(userId: string, code: string): Promise<void> {
    const link = await this.findOwnedByCode(userId, code);
    await this.linksRepository.remove(link);
    await this.clearCache(link.code);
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

  private async getNextId(userId: string): Promise<number> {
    const latestLink = await this.linksRepository.findOne({
      where: { userId },
      order: { id: 'DESC' },
    });
    return (latestLink?.id ?? 0) + 1;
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
