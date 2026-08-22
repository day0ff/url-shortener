import {
  Body,
  Controller,
  Get,
  Post,
  Render,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { User } from '../users/user.entity';
import { CreateLinkDto } from './dto/create-link.dto';
import { LinksService } from './links.service';

@Controller('links')
@UseGuards(AuthGuard)
export class LinksController {
  constructor(private readonly linksService: LinksService) {}

  @Get()
  @Render('links/list')
  async list(@Req() request: Request & { user: User }): Promise<{
    title: string;
    links: Array<{
      shortUrl: string;
      originalUrl: string;
      createdAt: Date;
      isActive: boolean;
    }>;
  }> {
    const links = await this.linksService.findByUserId(request.user.id);
    return {
      title: 'Your links',
      links: links.map((link) => ({
        shortUrl: `${request.protocol}://${request.get('host')}/${link.code}`,
        originalUrl: link.originalUrl,
        createdAt: link.createdAt,
        isActive: link.isActive,
      })),
    };
  }

  @Get('new')
  @Render('links/new')
  getNew(): { title: string } {
    return { title: 'Create a short link' };
  }

  @Post()
  @Render('links/new')
  async create(
    @Req() request: Request & { user: User },
    @Body() createLinkDto: CreateLinkDto,
  ): Promise<{
    title: string;
    link?: { code: string; originalUrl: string; shortUrl: string };
  }> {
    const link = await this.linksService.create(request.user.id, createLinkDto);
    return {
      title: 'Create a short link',
      link: {
        code: link.code,
        originalUrl: link.originalUrl,
        shortUrl: `${request.protocol}://${request.get('host')}/${link.code}`,
      },
    };
  }
}
