import {
  BeforeApplicationShutdown,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StatisticsStore } from './statistics.store';
import { DashboardSnapshot, HealthStatus } from './statistics.types';

const REFRESH_MS = 30_000;

@Injectable()
export class StatisticsService
  implements OnModuleInit, BeforeApplicationShutdown
{
  private timer?: ReturnType<typeof setInterval>;
  private inFlight?: Promise<void>;
  private countsQuery?: Promise<NonNullable<DashboardSnapshot['counts']>>;
  private readonly cache: Omit<DashboardSnapshot, 'uptimeSeconds'> = {
    counts: null,
    redirects: null,
    updatedAt: { counts: null, redirects: null, health: null },
    health: { application: 'healthy', redis: 'unknown', postgresql: 'unknown' },
  };

  constructor(
    private readonly store: StatisticsStore,
    private readonly database: DataSource,
  ) {}

  getSnapshot(): DashboardSnapshot {
    return { ...this.cache, uptimeSeconds: Math.floor(process.uptime()) };
  }

  onModuleInit(): void {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), REFRESH_MS);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.inFlight;
  }

  private refresh(): void {
    if (this.inFlight) {
      return;
    }
    const now = new Date();
    const timestamp = now.toISOString();
    this.inFlight = Promise.allSettled([
      this.store.read(now.getTime()),
      this.readCounts(),
      this.store.ping(),
    ])
      .then(([redirects, counts, redis]) => {
        if (redirects.status === 'fulfilled') {
          this.cache.redirects = redirects.value;
          this.cache.updatedAt.redirects = timestamp;
        }
        if (counts.status === 'fulfilled') {
          this.cache.counts = counts.value;
          this.cache.updatedAt.counts = timestamp;
        }
        const status = (result: PromiseSettledResult<unknown>): HealthStatus =>
          result.status === 'fulfilled' ? 'healthy' : 'unavailable';
        this.cache.health = {
          application: 'healthy',
          redis: status(redis),
          postgresql: status(counts),
        };
        this.cache.updatedAt.health = timestamp;
      })
      .finally(() => {
        this.inFlight = undefined;
      });
  }

  private async readCounts(): Promise<
    NonNullable<DashboardSnapshot['counts']>
  > {
    // Reuse a still-running query after a timeout so the dashboard cannot
    // accumulate pool waiters or running queries during an outage.
    this.countsQuery ??= this.database
      .query<{ links: string; users: string }[]>(
        'SELECT (SELECT count(*) FROM links) AS links, (SELECT count(*) FROM users) AS users',
      )
      .then(([row]) => ({
        storedLinks: Number(row.links),
        registeredAccounts: Number(row.users),
      }))
      .finally(() => {
        this.countsQuery = undefined;
      });

    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.countsQuery,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Statistics query timed out')),
            2000,
          );
          timeout.unref();
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }
}
