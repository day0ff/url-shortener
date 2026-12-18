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

      const deadline = Date.now() + 3000;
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
  });

  afterEach(async () => {
    await app.close();
  });
});
