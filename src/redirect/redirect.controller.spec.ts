import { NotFoundException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { EventEmitter } from 'node:events';
import { StatisticsCollector } from '../statistics/statistics.collector';
import { RedirectClicksService } from './redirect-clicks.service';
import { RedirectController } from './redirect.controller';
import { RedirectService } from './redirect.service';

describe('RedirectController', () => {
  const request = { method: 'GET', get: () => 'localhost' } as Request;
  const getDestination = jest.fn<Promise<string>, [string]>();
  const enqueue = jest.fn<Promise<void>, [string]>();
  const record = jest.fn();
  const controller = new RedirectController(
    { getDestination } as unknown as RedirectService,
    { enqueue } as unknown as RedirectClicksService,
    { record } as unknown as StatisticsCollector,
  );

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('sends the redirect before enqueueing the click', async () => {
    const response = Object.assign(new EventEmitter(), { redirect: jest.fn() });
    getDestination.mockResolvedValue('https://example.com/target');

    await controller.redirect(
      'abc123',
      request,
      response as unknown as Response,
    );

    expect(response.redirect).toHaveBeenCalledWith(
      302,
      'https://example.com/target',
    );
    expect(enqueue).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(
      expect.any(Number),
      'successful',
      undefined,
    );
    response.emit('finish');
    expect(enqueue).toHaveBeenCalledWith('abc123');
  });

  it('does not enqueue a click for a failed redirect', async () => {
    const response = Object.assign(new EventEmitter(), {
      status: jest.fn().mockReturnThis(),
      render: jest.fn(),
    });
    getDestination.mockRejectedValue(new NotFoundException());

    await controller.redirect(
      'missing',
      request,
      response as unknown as Response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(record).toHaveBeenCalledWith(
      expect.any(Number),
      'missing',
      undefined,
    );
    response.emit('finish');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('records an internal redirect error and preserves the rejection', async () => {
    const error = new Error('Redis unavailable');
    getDestination.mockRejectedValue(error);
    await expect(
      controller.redirect('abc123', request, {} as Response),
    ).rejects.toBe(error);
    expect(record).toHaveBeenCalledWith(
      expect.any(Number),
      'errors',
      undefined,
    );
  });

  it.each([
    ['abc123', 'HEAD'],
    ['favicon.ico', 'GET'],
  ])('excludes %s %s from dashboard counters', async (code, method) => {
    const response = Object.assign(new EventEmitter(), { redirect: jest.fn() });
    getDestination.mockResolvedValue('https://example.com/target');
    await controller.redirect(
      code,
      { ...request, method } as Request,
      response as unknown as Response,
    );
    expect(record).not.toHaveBeenCalled();
  });
});
