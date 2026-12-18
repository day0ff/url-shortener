import { StatisticsCollector } from './statistics.collector';
import { StatisticsStore } from './statistics.store';
import { DAY_MS, StatisticsBatch } from './statistics.types';

describe('StatisticsCollector', () => {
  const write = jest.fn<Promise<void>, [StatisticsBatch]>();
  const now = Date.UTC(2026, 11, 18, 0, 1);
  let collector: StatisticsCollector;

  beforeEach(() => {
    jest.useFakeTimers({ now });
    write.mockReset().mockResolvedValue(undefined);
    collector = new StatisticsCollector({
      write,
    } as unknown as StatisticsStore);
    collector.onModuleInit();
  });

  afterEach(async () => {
    await collector.beforeApplicationShutdown();
    jest.useRealTimers();
  });

  it('flushes in-memory counters using the request day across UTC midnight', async () => {
    collector.record(now - 120_000, 'missing', 'cacheMisses');
    collector.record(now, 'successful', 'cacheHits');
    expect(write).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(10_000);
    const [batch] = write.mock.calls[0];
    const today = Math.floor(now / DAY_MS);
    expect(batch.firstEventAt).toBe(now - 120_000);
    expect(batch.lifetime.successful).toBe(1);
    expect(batch.days.get(today - 1)).toMatchObject({
      missing: 1,
      cacheMisses: 1,
    });
    expect(batch.days.get(today)).toMatchObject({
      successful: 1,
      cacheHits: 1,
    });
  });

  it('drops an unconfirmed batch and flushes later events on shutdown', async () => {
    write.mockRejectedValueOnce(new Error('Redis unavailable'));
    collector.record(now, 'errors');
    await jest.advanceTimersByTimeAsync(10_000);
    collector.record(now, 'successful', 'cacheHits');
    await collector.beforeApplicationShutdown();
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1][0].lifetime.successful).toBe(1);
    expect([...write.mock.calls[1][0].days.values()][0].errors).toBe(0);
  });
});
