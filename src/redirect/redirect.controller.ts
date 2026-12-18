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
import { RedirectClicksService } from './redirect-clicks.service';
import { RedirectService } from './redirect.service';

@Controller()
export class RedirectController {
  constructor(
    private readonly redirectService: RedirectService,
    private readonly redirectClicks: RedirectClicksService,
  ) {}

  @Get(':code')
  async redirect(
    @Param('code') code: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    try {
      const destination = await this.redirectService.getDestination(code);
      if (request.method === 'GET') {
        response.once('finish', () => {
          void this.redirectClicks.enqueue(code);
        });
      }
      response.redirect(302, destination);
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      }

      response.status(404).render('redirect/not-found', {
        title: 'Link not found',
        shortUrl: `${request.protocol}://${request.get('host')}/${code}`,
      });
    }
  }
}
