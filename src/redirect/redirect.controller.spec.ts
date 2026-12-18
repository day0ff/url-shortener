import { NotFoundException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { EventEmitter } from 'node:events';
import { RedirectClicksService } from './redirect-clicks.service';
import { RedirectController } from './redirect.controller';
import { RedirectService } from './redirect.service';

describe('RedirectController', () => {
  const request = { method: 'GET', get: () => 'localhost' } as Request;
  const getDestination = jest.fn<Promise<string>, [string]>();
  const enqueue = jest.fn<Promise<void>, [string]>();
  const controller = new RedirectController(
    { getDestination } as unknown as RedirectService,
    { enqueue } as unknown as RedirectClicksService,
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
    response.emit('finish');
    expect(enqueue).not.toHaveBeenCalled();
  });
});
