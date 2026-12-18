import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { RedisService } from './redis/redis.service';

describe('AppController', () => {
  let appController: AppController;
  const ping = jest.fn().mockResolvedValue('PONG');

  beforeEach(async () => {
    ping.mockClear();
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: RedisService,
          useValue: { ping },
        },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return the home view model', () => {
      const { title, idempotencyKey } = appController.getHome();
      expect(title).toBe('URL Shortener');
      expect(typeof idempotencyKey).toBe('string');
    });
  });

  describe('health', () => {
    afterEach(() => jest.restoreAllMocks());

    it('serves both checks in development', async () => {
      jest.replaceProperty(process, 'env', {
        ...process.env,
        NODE_ENV: 'development',
      });

      expect(appController.getHealth()).toEqual({ status: 'ok' });
      await expect(appController.getRedisHealth()).resolves.toEqual({
        status: 'pong',
      });
    });

    it('returns not found in production without pinging Redis', async () => {
      jest.replaceProperty(process, 'env', {
        ...process.env,
        NODE_ENV: 'production',
      });

      expect(() => appController.getHealth()).toThrow(NotFoundException);
      await expect(appController.getRedisHealth()).rejects.toThrow(
        NotFoundException,
      );
      expect(ping).not.toHaveBeenCalled();
    });
  });
});
