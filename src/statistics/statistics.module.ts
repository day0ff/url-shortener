import { Module } from '@nestjs/common';
import { StatisticsCollector } from './statistics.collector';
import { StatisticsController } from './statistics.controller';
import { StatisticsService } from './statistics.service';
import { StatisticsStore } from './statistics.store';

@Module({
  controllers: [StatisticsController],
  providers: [StatisticsStore, StatisticsCollector, StatisticsService],
  exports: [StatisticsCollector],
})
export class StatisticsModule {}
