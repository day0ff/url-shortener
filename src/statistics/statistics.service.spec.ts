import { DataSource } from 'typeorm';
import { StatisticsService } from './statistics.service';
import { StatisticsStore } from './statistics.store';

describe('StatisticsService', () => {
  it('serves cached metrics and keeps their timestamps when dependencies fail', async () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 11, 18) });
    const data = {
      collectedSince: null,
      detailCollectedSince: null,
      periods: {
        today: { successful: 0, missing: 0, errors: 0 },
        week: { successful: 0, missing: 0, errors: 0 },
        month: { successful: 0, missing: 0, errors: 0 },
        all: { successful: 0, missing: null, errors: null },
      },
      lifetimeSuccessful: 0,
      activity: [],
      outcomes: null,
      completedLookups: 0,
      cacheHitRate: null,
    };
    const read = jest.fn().mockResolvedValue(data);
    const ping = jest.fn().mockResolvedValue(undefined);
    const query = jest.fn().mockResolvedValue([{ links: '10', users: '2' }]);
    const service = new StatisticsService(
      { read, ping } as unknown as StatisticsStore,
      { query } as unknown as DataSource,
    );

    try {
      expect(service.getSnapshot().counts).toBeNull();
      service.onModuleInit();
      await jest.advanceTimersByTimeAsync(0);
      const first = service.getSnapshot();
      expect(first.counts).toEqual({ storedLinks: 10, registeredAccounts: 2 });
      expect(first.redirects).toEqual(data);
      expect(service.getSnapshot()).toEqual(first);
      expect(query).toHaveBeenCalledTimes(1);

      read.mockRejectedValue(new Error('Redis unavailable'));
      ping.mockRejectedValue(new Error('Redis unavailable'));
      query.mockReturnValue(new Promise(() => {}));
      await jest.advanceTimersByTimeAsync(32_000);
      const stale = service.getSnapshot();
      expect(stale.redirects).toEqual(data);
      expect(stale.counts).toEqual(first.counts);
      expect(stale.updatedAt.redirects).toBe(first.updatedAt.redirects);
      expect(stale.updatedAt.counts).toBe(first.updatedAt.counts);
      expect(stale.health).toEqual({
        application: 'healthy',
        redis: 'unavailable',
        postgresql: 'unavailable',
      });

      await jest.advanceTimersByTimeAsync(30_000);
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      await service.beforeApplicationShutdown();
      jest.useRealTimers();
    }
  });
});
