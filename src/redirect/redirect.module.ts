import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { StatisticsModule } from '../statistics/statistics.module';
import { Link } from '../links/link.entity';
import { RedisModule } from '../redis/redis.module';
import { RedirectClicksService } from './redirect-clicks.service';
import { RedirectController } from './redirect.controller';
import { RedirectService } from './redirect.service';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([Link]),
    RedisModule,
    StatisticsModule,
  ],
  controllers: [RedirectController],
  providers: [RedirectService, RedirectClicksService],
})
export class RedirectModule {}
