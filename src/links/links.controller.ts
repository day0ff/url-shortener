import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Render,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AuthGuard } from '../auth/auth.guard';
import { User } from '../users/user.entity';
import { CreateLinkDto } from './dto/create-link.dto';
import { CreateLinkRequestDto } from './dto/create-link-request.dto';
import { LinkCapacityException } from './link-capacity.exception';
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
      code: string;
      shortUrl: string;
      originalUrl: string;
      clickCount: string;
      createdAt: Date;
      isActive: boolean;
    }>;
  }> {
    const links = await this.linksService.findByUserId(request.user.id);
    return {
      title: 'Your links',
      links: links.map((link) => ({
        code: link.code,
        shortUrl: `${request.protocol}://${request.get('host')}/${link.code}`,
        originalUrl: link.originalUrl,
        clickCount: link.clickCount,
        createdAt: link.createdAt,
        isActive: link.isActive,
      })),
    };
  }

  @Get('new')
  @Render('links/new')
  getNew(): { title: string; idempotencyKey: string } {
    return { title: 'Create a short link', idempotencyKey: randomUUID() };
  }

  @Get(':code/edit')
  @Render('links/edit')
  async getEdit(
    @Req() request: Request & { user: User },
    @Param('code') code: string,
  ): Promise<{
    title: string;
    link: { code: string; originalUrl: string; shortUrl: string };
  }> {
    const link = await this.linksService.findOwnedByCode(request.user.id, code);
    return {
      title: 'Edit link',
      link: {
        code: link.code,
        originalUrl: link.originalUrl,
        shortUrl: `${request.protocol}://${request.get('host')}/${link.code}`,
      },
    };
  }

  @Post()
  @Render('links/new')
  async create(
    @Req() request: Request & { user: User },
    @Body() createLinkDto: CreateLinkRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{
    title: string;
    link?: { code: string; originalUrl: string; shortUrl: string };
    error?: string;
    idempotencyKey?: string;
  }> {
    try {
      const link = await this.linksService.create(
        request.user.id,
        createLinkDto,
      );
      return {
        title: 'Create a short link',
        link: {
          code: link.code,
          originalUrl: link.originalUrl,
          shortUrl: `${request.protocol}://${request.get('host')}/${link.code}`,
        },
      };
    } catch (error) {
      if (!(error instanceof LinkCapacityException)) {
        throw error;
      }
      response.status(error.getStatus());
      return {
        title: 'Create a short link',
        error: error.message,
        idempotencyKey: createLinkDto.idempotencyKey,
      };
    }
  }

  @Post(':code/edit')
  @Render('links/edit')
  async update(
    @Req() request: Request & { user: User },
    @Param('code') code: string,
    @Body() createLinkDto: CreateLinkDto,
  ): Promise<{
    title: string;
    link: { code: string; originalUrl: string; shortUrl: string };
    success?: boolean;
  }> {
    const link = await this.linksService.update(
      request.user.id,
      code,
      createLinkDto,
    );
    return {
      title: 'Edit link',
      success: true,
      link: {
        code: link.code,
        originalUrl: link.originalUrl,
        shortUrl: `${request.protocol}://${request.get('host')}/${link.code}`,
      },
    };
  }

  @Post(':code/deactivate')
  async deactivate(
    @Req() request: Request & { user: User },
    @Param('code') code: string,
    @Res() response: Response,
  ): Promise<void> {
    await this.linksService.deactivate(request.user.id, code);
    response.redirect('/links');
  }

  @Post(':code/activate')
  async activate(
    @Req() request: Request & { user: User },
    @Param('code') code: string,
    @Res() response: Response,
  ): Promise<void> {
    await this.linksService.activate(request.user.id, code);
    response.redirect('/links');
  }

  @Post(':code/delete')
  async remove(
    @Req() request: Request & { user: User },
    @Param('code') code: string,
    @Res() response: Response,
  ): Promise<void> {
    await this.linksService.remove(request.user.id, code);
    response.redirect('/links');
  }
}
