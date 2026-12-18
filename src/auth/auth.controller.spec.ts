import { HttpStatus, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuthService } from './auth.service';
import { RedisService } from '../redis/redis.service';

describe('Auth throttling', () => {
  const credentials = { email: 'User@example.com', password: 'password' };
  const request = { ip: '192.0.2.1' } as Request;
  const login = jest.fn();
  const register = jest.fn();
  const reserveRateLimit = jest.fn<
    Promise<boolean>,
    [string, number, number]
  >();
  const releaseRateLimit = jest.fn();
  const setHeader = jest.fn();
  const redirect = jest.fn();
  const render = jest.fn();
  const response = { setHeader, redirect, render } as unknown as Response;
  const rateLimit = new AuthRateLimitService({
    reserveRateLimit,
    releaseRateLimit,
  } as unknown as RedisService);
  const controller = new AuthController(
    { login, register } as unknown as AuthService,
    new ConfigService(),
    rateLimit,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    reserveRateLimit.mockResolvedValue(true);
  });

  afterEach(() => jest.restoreAllMocks());

  it('rejects login before authentication when the IP budget is exhausted', async () => {
    reserveRateLimit.mockResolvedValueOnce(false);

    await expect(
      controller.login(credentials, request, response),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
    expect(setHeader).toHaveBeenCalledWith('Retry-After', expect.any(Number));
    expect(login).not.toHaveBeenCalled();
  });

  it('shares an account budget across IPs and email capitalization', async () => {
    login.mockRejectedValueOnce(new UnauthorizedException('Invalid login.'));
    await controller.login(credentials, request, response);
    expect(render).toHaveBeenCalledWith('auth/login', {
      title: 'Log in',
      error: 'Invalid login.',
    });
    expect(releaseRateLimit).not.toHaveBeenCalled();

    reserveRateLimit.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(
      controller.login(
        { ...credentials, email: 'user@example.com' },
        { ip: '192.0.2.2' } as Request,
        response,
      ),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
    expect(reserveRateLimit.mock.calls[1][0]).toBe(
      reserveRateLimit.mock.calls[3][0],
    );
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('releases the account reservation and redirects after a successful login', async () => {
    login.mockResolvedValueOnce({ sessionId: 'session' });

    await controller.login(credentials, request, response);

    expect(releaseRateLimit).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith('/links');
  });

  it('allows registration with capacity and rejects it once the IP limit is reached', async () => {
    await expect(
      controller.register(credentials, request, response),
    ).resolves.toMatchObject({ success: true });

    reserveRateLimit.mockResolvedValueOnce(false);
    await expect(
      controller.register(credentials, request, response),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });
    expect(register).toHaveBeenCalledTimes(1);
  });
});
