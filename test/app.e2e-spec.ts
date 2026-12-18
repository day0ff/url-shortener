import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import hbs from 'hbs';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module';
import { Link } from '../src/links/link.entity';
import { RedisService } from '../src/redis/redis.service';
import { StatisticsCollector } from '../src/statistics/statistics.collector';
import { StatisticsStore } from '../src/statistics/statistics.store';
import { User } from '../src/users/user.entity';

describe('AppController (e2e)', () => {
  let app: INestApplication<App> & NestExpressApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    app.setBaseViewsDir(join(process.cwd(), 'src/views'));
    app.setViewEngine('hbs');
    app.setLocal('layout', 'layouts/main.hbs');
    const handlebars = hbs as { registerPartials(directory: string): void };
    handlebars.registerPartials(join(process.cwd(), 'src/views'));
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(/Shorten your links,/);
  });

  it('/auth/login (GET)', () => {
    return request(app.getHttpServer())
      .get('/auth/login')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(/Log in/);
  });

  it('counts cached and uncached GET redirects and displays the total', async () => {
    const database = app.get(DataSource);
    const redis = app.get(RedisService);
    const users = database.getRepository(User);
    const links = database.getRepository(Link);
    const code = randomBytes(8).toString('hex');
    const sessionId = randomUUID();
    const owner = await users.save({
      email: `${randomUUID()}@example.com`,
      passwordHash: 'unused',
    });
    const http = request(app.getHttpServer());

    try {
      await links.insert({
        userId: owner.id,
        id: 1,
        code,
        originalUrl: 'https://example.com/target',
      });
      await redis.set(`session:${sessionId}`, owner.id, 30);

      await http.get(`/${code}`).expect(302);
      expect(await redis.get(`link:${code}`)).toBe(
        'https://example.com/target',
      );
      await http.head(`/${code}`).expect(302);
      await Promise.all(
        Array.from({ length: 5 }, () => http.get(`/${code}`).expect(302)),
      );

      const deadline = Date.now() + 12_000;
      let saved = await links.findOneByOrFail({ code });
      while (BigInt(saved.clickCount) < 6n && Date.now() < deadline) {
        await delay(50);
        saved = await links.findOneByOrFail({ code });
      }
      expect(saved.clickCount).toBe('6');
      await http
        .get('/links')
        .set('Cookie', `sessionId=${sessionId}`)
        .expect(200)
        .expect(/<strong>6<\/strong>/);
    } finally {
      await redis.delete(`session:${sessionId}`);
      await redis.delete(`link:${code}`);
      await users.delete(owner.id);
    }
  }, 15_000);

  it('serves the public dashboard ahead of the redirect route', async () => {
    const http = request(app.getHttpServer());
    await http
      .get('/dashboard')
      .expect(200)
      .expect(/Public statistics/);
    const result = await http
      .get('/api/stats')
      .set('Cookie', 'sessionId=nonexistent')
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(Object.keys(result.body as object).sort()).toEqual([
      'counts',
      'health',
      'redirects',
      'updatedAt',
      'uptimeSeconds',
    ]);
    await http.get('/health').expect(200, { status: 'ok' });
  });

  it('persists UTC activity and counts cache hits separately from redirect outcomes', async () => {
    const store = app.get(StatisticsStore);
    const collector = app.get(StatisticsCollector);
    const now = Date.now();
    const before = await store.read(now);
    collector.record(now, 'successful', 'cacheHits');
    collector.record(now, 'missing', 'cacheMisses');
    collector.record(now, 'errors');
    await collector.beforeApplicationShutdown();

    const after = await store.read(now);
    expect(after.lifetimeSuccessful).toBe(before.lifetimeSuccessful + 1);
    expect(after.completedLookups).toBe(before.completedLookups + 2);
    expect(after.outcomes).toEqual({
      successful: (before.outcomes?.successful ?? 0) + 1,
      missing: (before.outcomes?.missing ?? 0) + 1,
      errors: (before.outcomes?.errors ?? 0) + 1,
    });
    for (const period of ['today', 'week', 'month', 'all'] as const) {
      expect(after.periods[period]).toEqual({
        successful: (before.periods[period].successful ?? 0) + 1,
        missing: (before.periods[period].missing ?? 0) + 1,
        errors: (before.periods[period].errors ?? 0) + 1,
      });
    }
    expect(after.activity).toHaveLength(7);
    expect(after.activity.at(-1)).toEqual({
      date: new Date(now).toISOString().slice(0, 10),
      successful: (before.activity.at(-1)?.successful ?? 0) + 1,
    });
  });

  afterEach(async () => {
    await app.close();
  });
});
