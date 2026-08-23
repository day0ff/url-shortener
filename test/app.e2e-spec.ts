import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import hbs from 'hbs';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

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
    hbs.registerPartials(join(process.cwd(), 'src/views'));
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

  afterEach(async () => {
    await app.close();
  });
});
