import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateLinkDto } from './dto/create-link.dto';
import { Link } from './link.entity';
import { generateShortCode } from './short-code.generator';

@Injectable()
export class LinksService {
  constructor(
    @InjectRepository(Link)
    private readonly linksRepository: Repository<Link>,
  ) {}

  async create(userId: string, createLinkDto: CreateLinkDto): Promise<Link> {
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
        return await this.linksRepository.save(link);
      } catch (error) {
        if (!this.isUniqueViolation(error)) {
          throw error;
        }
      }
    }

    throw new Error('Unable to generate a unique short code.');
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
    return this.linksRepository.save(link);
  }

  async deactivate(userId: string, code: string): Promise<Link> {
    const link = await this.findOwnedByCode(userId, code);
    link.isActive = false;
    return this.linksRepository.save(link);
  }

  async activate(userId: string, code: string): Promise<Link> {
    const link = await this.findOwnedByCode(userId, code);
    link.isActive = true;
    return this.linksRepository.save(link);
  }

  async remove(userId: string, code: string): Promise<void> {
    const link = await this.findOwnedByCode(userId, code);
    await this.linksRepository.remove(link);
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
