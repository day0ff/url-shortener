import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { StatisticsStore } from './statistics.store';
import {
  RETENTION_DAYS,
  CacheLookup,
  DAY_MS,
  emptyCounters,
  RedirectOutcome,
  StatisticsBatch,
} from './statistics.types';

function newBatch(): StatisticsBatch {
  return {
    firstEventAt: 0,
    lifetime: { successful: 0, missing: 0, errors: 0 },
    days: new Map(),
  };
}

@Injectable()
export class StatisticsCollector
  implements OnModuleInit, BeforeApplicationShutdown
{
  private readonly logger = new Logger(StatisticsCollector.name);
  private pending = newBatch();
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;

  constructor(private readonly store: StatisticsStore) {}

  record(at: number, outcome: RedirectOutcome, lookup?: CacheLookup): void {
    const batch = this.pending;
    if (!batch.firstEventAt || at < batch.firstEventAt) {
      batch.firstEventAt = at;
    }
    batch.lifetime[outcome]++;

    const day = Math.floor(at / DAY_MS);
    let counters = batch.days.get(day);
    if (!counters) {
      if (batch.days.size === RETENTION_DAYS) {
        const oldest = Math.min(...batch.days.keys());
        if (day < oldest) {
          return;
        }
        batch.days.delete(oldest);
      }
      counters = emptyCounters();
      batch.days.set(day, counters);
    }
    counters[outcome]++;
    if (lookup) {
      counters[lookup]++;
    }
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.flush(), 10_000);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.inFlight;
    await this.flush();
  }

  private flush(): Promise<void> | undefined {
    if (this.inFlight || !this.pending.firstEventAt) {
      return this.inFlight;
    }

    const batch = this.pending;
    this.pending = newBatch();
    this.inFlight = this.store
      .write(batch)
      .catch(() => {
        this.logger.warn('Redirect statistics batch could not be confirmed');
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }
}
