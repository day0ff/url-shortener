import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import type Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { RedisService } from '../redis/redis.service';
import {
  ACTIVITY_DAYS,
  COUNTERS,
  DAY_MS,
  emptyCounters,
  RedirectStatistics,
  RETENTION_DAYS,
  StatisticsBatch,
} from './statistics.types';

const LIFETIME_KEY = 'stats:redirects:lifetime';
const UPGRADE_RETENTION = `
  if redis.call('HEXISTS', KEYS[1], 'retentionVersion') == 1 then return end
  local today = tonumber(ARGV[1])
  local retention = #KEYS - 1
  local originalRetention = tonumber(ARGV[2])
  local dayMilliseconds = tonumber(ARGV[3])
  local start = tonumber(redis.call('HGET', KEYS[1], 'startedAt'))
  if start then
    local coverage = math.max(start, (today - originalRetention + 1) * dayMilliseconds)
    redis.call('HSET', KEYS[1], 'detailStartedAt', string.format('%.0f', coverage))
    for i = 2, #KEYS do
      local day = today - retention + i - 1
      if redis.call('EXISTS', KEYS[i]) == 1 then
        for _, field in ipairs({'missing', 'errors'}) do
          local amount = tonumber(redis.call('HGET', KEYS[i], field)) or 0
          redis.call('HINCRBY', KEYS[1], field, amount)
        end
        redis.call('EXPIREAT', KEYS[i], (day + retention) * dayMilliseconds / 1000)
      end
    end
  end
  redis.call('HSET', KEYS[1], 'retentionVersion', '30')
`;
const WRITE_BATCH = `
  local batch = cjson.decode(ARGV[1])
  local start = tonumber(redis.call('HGET', KEYS[1], 'startedAt'))
  if not start or batch.firstEventAt < start then
    redis.call('HSET', KEYS[1], 'startedAt', string.format('%.0f', batch.firstEventAt))
  end
  redis.call('HSETNX', KEYS[1], 'detailStartedAt', string.format('%.0f', batch.firstEventAt))
  for field, value in pairs(batch.lifetime) do
    redis.call('HINCRBY', KEYS[1], field, value)
  end
  for i, day in ipairs(batch.days) do
    local key = KEYS[i + 1]
    for field, value in pairs(day.counters) do
      redis.call('HINCRBY', key, field, value)
    end
    redis.call('EXPIREAT', key, day.expiresAt)
  end
  return 1
`;

function dayKey(day: number): string {
  return `stats:redirects:day:${new Date(day * DAY_MS).toISOString().slice(0, 10)}`;
}

@Injectable()
export class StatisticsStore implements OnApplicationShutdown {
  private readonly client: Redis;

  constructor(private readonly redis: RedisService) {
    this.client = redis.createBackgroundClient();
  }

  private retainedDays(today: number): number[] {
    return Array.from(
      { length: RETENTION_DAYS },
      (_, index) => today - RETENTION_DAYS + 1 + index,
    );
  }

  private async ensureRetention(today: number, days: number[]): Promise<void> {
    await this.client.eval(
      UPGRADE_RETENTION,
      days.length + 1,
      LIFETIME_KEY,
      ...days.map(dayKey),
      today,
      ACTIVITY_DAYS,
      DAY_MS,
    );
  }

  async write(batch: StatisticsBatch): Promise<void> {
    const today = Math.floor(Date.now() / DAY_MS);
    const retainedDays = this.retainedDays(today);
    await this.ensureRetention(today, retainedDays);
    const oldestDay = retainedDays[0];
    const days = [...batch.days]
      .filter(([day]) => day >= oldestDay)
      .map(([day, counters]) => ({
        key: dayKey(day),
        // A day drops out of the visible window at this UTC midnight.
        expiresAt: ((day + RETENTION_DAYS) * DAY_MS) / 1000,
        counters,
      }));
    await this.client.eval(
      WRITE_BATCH,
      days.length + 1,
      LIFETIME_KEY,
      ...days.map(({ key }) => key),
      JSON.stringify({
        firstEventAt: batch.firstEventAt,
        lifetime: batch.lifetime,
        days,
      }),
    );
  }

  async read(now: number): Promise<RedirectStatistics> {
    const today = Math.floor(now / DAY_MS);
    const days = this.retainedDays(today);
    await this.ensureRetention(today, days);
    const read = this.client.multi().hgetall(LIFETIME_KEY);
    for (const day of days) {
      read.hgetall(dayKey(day));
    }
    const replies = await read.exec();
    if (!replies) {
      throw new Error('Statistics read did not complete');
    }
    const [lifetime, ...daily] = replies.map(([error, hash]) => {
      if (error) {
        throw error;
      }
      return hash as Record<string, string>;
    });

    const startedAt = Number(lifetime.startedAt) || null;
    const detailStartedAt = Number(lifetime.detailStartedAt) || null;
    const detailDay =
      detailStartedAt === null ? null : Math.floor(detailStartedAt / DAY_MS);
    const sum = (length: number) => {
      const totals = emptyCounters();
      for (const bucket of daily.slice(-length)) {
        for (const field of COUNTERS) {
          totals[field] += Number(bucket[field] ?? 0);
        }
      }
      return totals;
    };
    const recent = (length: number) => {
      const totals = sum(length);
      return {
        successful: totals.successful,
        missing: totals.missing,
        errors: totals.errors,
      };
    };
    const week = recent(ACTIVITY_DAYS);
    const activity = days.slice(-ACTIVITY_DAYS).map((day, index) => ({
      date: new Date(day * DAY_MS).toISOString().slice(0, 10),
      successful:
        detailDay !== null && day >= detailDay
          ? Number(daily[daily.length - ACTIVITY_DAYS + index].successful ?? 0)
          : null,
    }));
    const totals = sum(ACTIVITY_DAYS);
    const completedLookups = totals.cacheHits + totals.cacheMisses;
    return {
      collectedSince:
        startedAt === null ? null : new Date(startedAt).toISOString(),
      detailCollectedSince:
        detailStartedAt === null
          ? null
          : new Date(detailStartedAt).toISOString(),
      lifetimeSuccessful: Number(lifetime.successful ?? 0),
      activity,
      outcomes: detailStartedAt === null ? null : week,
      periods: {
        today: recent(1),
        week,
        month: recent(RETENTION_DAYS),
        all: {
          successful: Number(lifetime.successful ?? 0),
          missing:
            detailStartedAt === null ? null : Number(lifetime.missing ?? 0),
          errors:
            detailStartedAt === null ? null : Number(lifetime.errors ?? 0),
        },
      },
      completedLookups,
      cacheHitRate: completedLookups
        ? totals.cacheHits / completedLookups
        : null,
    };
  }

  async ping(): Promise<void> {
    await this.redis.ping(this.client);
  }

  async allowRequest(
    identity: string,
  ): Promise<{ allowed: boolean; retryAfter: number }> {
    const seconds = Math.floor(Date.now() / 1000);
    const retryAfter = 60 - (seconds % 60);
    const digest = createHash('sha256').update(identity).digest('hex');
    const allowed = await this.redis
      .reserveRateLimit(
        `stats-rate:${digest}:${Math.floor(seconds / 60)}`,
        60,
        retryAfter,
        this.client,
      )
      .catch(() => true);
    return { allowed, retryAfter };
  }

  onApplicationShutdown(): void {
    this.client.disconnect();
  }
}
