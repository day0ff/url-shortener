import {
  Controller,
  Get,
  Header,
  HttpException,
  HttpStatus,
  Render,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { StatisticsService } from './statistics.service';
import { StatisticsStore } from './statistics.store';
import type { DashboardSnapshot } from './statistics.types';

@Controller()
export class StatisticsController {
  constructor(
    private readonly statistics: StatisticsService,
    private readonly store: StatisticsStore,
  ) {}

  @Get('dashboard')
  @Header('Cache-Control', 'private, no-store')
  @Render('dashboard')
  dashboard(): { title: string; publicDashboard: boolean } {
    return { title: 'Public statistics', publicDashboard: true };
  }

  @Get('api/stats')
  @Header('Cache-Control', 'no-store')
  async snapshot(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DashboardSnapshot> {
    const { allowed, retryAfter } = await this.store.allowRequest(
      request.ip ?? 'unknown',
    );
    if (!allowed) {
      response.setHeader('Retry-After', retryAfter);
      throw new HttpException(
        'Too many requests.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return this.statistics.getSnapshot();
  }
}
