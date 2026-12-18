import { MiddlewareConsumer, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { DatabaseModule } from './database/database.module';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './auth/auth.module';
import { LinksModule } from './links/links.module';
import { StatisticsModule } from './statistics/statistics.module';
import { RedirectModule } from './redirect/redirect.module';
import { validateEnvironment } from './common/validate-environment';
import { SessionMiddleware } from './auth/auth.session.middleware';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    DatabaseModule,
    RedisModule,
    AuthModule,
    LinksModule,
    StatisticsModule,
    RedirectModule,
  ],
  controllers: [AppController],
  providers: [],
})
export class AppModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SessionMiddleware).exclude('api/stats').forRoutes('*');
  }
}
