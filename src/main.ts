import { join } from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import hbs from 'hbs';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
  });
  const trustedProxies = process.env.TRUSTED_PROXY_ADDRESSES?.trim();
  if (trustedProxies) {
    app.set('trust proxy', trustedProxies);
  }
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.setBaseViewsDir(join(__dirname, 'views'));
  app.setViewEngine('hbs');
  app.setLocal('layout', 'layouts/main.hbs');
  const handlebars = hbs as { registerPartials(directory: string): void };
  handlebars.registerPartials(join(__dirname, 'views'));
  app.useStaticAssets(join(process.cwd(), 'public'));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Startup failed: ${message}\n`, () => process.exit(1));
});
