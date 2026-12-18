import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Req,
  Res,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Response } from 'express';
import { StatisticsCollector } from '../statistics/statistics.collector';
import type {
  CacheLookup,
  RedirectOutcome,
} from '../statistics/statistics.types';
import { RedirectClicksService } from './redirect-clicks.service';
import { RedirectService } from './redirect.service';

const SHORT_CODE = /^[a-zA-Z0-9]{4,16}$/;

@Controller()
export class RedirectController {
  constructor(
    private readonly redirectService: RedirectService,
    private readonly redirectClicks: RedirectClicksService,
    private readonly statistics: StatisticsCollector,
  ) {}

  @Get(':code')
  async redirect(
    @Param('code') code: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const observation: { lookup?: CacheLookup } | undefined =
      request.method === 'GET' && SHORT_CODE.test(code) ? {} : undefined;
    const requestedAt = observation ? Date.now() : 0;
    let outcome: RedirectOutcome = 'errors';
    try {
      const destination = await this.redirectService.getDestination(
        code,
        observation,
      );
      if (request.method === 'GET') {
        response.once('finish', () => {
          void this.redirectClicks.enqueue(code);
        });
      }
      response.redirect(302, destination);
      outcome = 'successful';
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      }

      response.status(404).render('redirect/not-found', {
        title: 'Link not found',
        shortUrl: `${request.protocol}://${request.get('host')}/${code}`,
      });
      outcome = 'missing';
    } finally {
      if (observation) {
        this.statistics.record(requestedAt, outcome, observation.lookup);
      }
    }
  }
}
