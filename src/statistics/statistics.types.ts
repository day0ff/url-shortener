export const DAY_MS = 86_400_000;
export const ACTIVITY_DAYS = 7;
export const RETENTION_DAYS = 30;

export const COUNTERS = [
  'successful',
  'missing',
  'errors',
  'cacheHits',
  'cacheMisses',
] as const;

export type Counters = Record<(typeof COUNTERS)[number], number>;
export type RedirectOutcome = 'successful' | 'missing' | 'errors';
export type CacheLookup = 'cacheHits' | 'cacheMisses';

export function emptyCounters(): Counters {
  return { successful: 0, missing: 0, errors: 0, cacheHits: 0, cacheMisses: 0 };
}

export interface StatisticsBatch {
  firstEventAt: number;
  lifetime: Record<RedirectOutcome, number>;
  days: Map<number, Counters>;
}

export type PeriodOutcomes = Record<RedirectOutcome, number | null>;

export interface RedirectStatistics {
  detailCollectedSince: string | null;
  periods: Record<'today' | 'week' | 'month' | 'all', PeriodOutcomes>;
  collectedSince: string | null;
  lifetimeSuccessful: number;
  activity: { date: string; successful: number | null }[];
  outcomes: Pick<Counters, RedirectOutcome> | null;
  completedLookups: number;
  cacheHitRate: number | null;
}

export type HealthStatus = 'healthy' | 'unavailable' | 'unknown';

export interface DashboardSnapshot {
  uptimeSeconds: number;
  counts: { storedLinks: number; registeredAccounts: number } | null;
  redirects: RedirectStatistics | null;
  updatedAt: {
    counts: string | null;
    redirects: string | null;
    health: string | null;
  };
  health: {
    application: 'healthy';
    redis: HealthStatus;
    postgresql: HealthStatus;
  };
}
