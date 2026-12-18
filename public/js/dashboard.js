(() => {
  const fields = Object.fromEntries(
    Array.from(document.querySelectorAll('[data-stat]'), (field) => [
      field.dataset.stat,
      field,
    ]),
  );
  const message = document.getElementById('stats-message');
  const number = new Intl.NumberFormat();
  const percent = new Intl.NumberFormat(undefined, {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  const timestamp = new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const fullDate = new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  let active = false;
  let lastSnapshot;

  function set(key, text) {
    fields[key].textContent = text;
  }

  function count(value) {
    return value == null ? '—' : number.format(value);
  }

  function age(seconds) {
    const parts = [
      [Math.floor(seconds / 86400), 'd'],
      [Math.floor((seconds % 86400) / 3600), 'h'],
      [Math.floor((seconds % 3600) / 60), 'm'],
    ].filter(([value]) => value > 0);
    return parts.length
      ? parts.map(([value, unit]) => value + unit).join(' ')
      : '<1m';
  }

  function freshness(key, time, label) {
    const stale = time && Date.now() - Date.parse(time) > 65_000;
    set(
      key,
      time
        ? `${label} ${timestamp.format(new Date(time))} UTC${stale ? ' · stale' : ''}`
        : 'Unavailable',
    );
  }

  function render(snapshot) {
    const { counts, redirects, health, updatedAt } = snapshot;
    set('uptime', age(snapshot.uptimeSeconds));
    set('links', count(counts?.storedLinks));
    set('accounts', count(counts?.registeredAccounts));
    set(
      'since',
      redirects?.collectedSince
        ? `Collected since ${fullDate.format(new Date(redirects.collectedSince))} UTC`
        : redirects
          ? 'No redirects measured yet'
          : 'Collection date unavailable',
    );
    const detailSince = redirects?.detailCollectedSince;
    set(
      'detail-since',
      detailSince
        ? `Daily totals cover available data since ${fullDate.format(new Date(detailSince))} UTC.`
        : '',
    );
    set('success-all', count(redirects?.lifetimeSuccessful));
    set('detail-all', count(redirects?.lifetimeSuccessful));
    for (const period of ['today', 'week', 'month']) {
      set(`success-${period}`, count(redirects?.periods?.[period]?.successful));
    }
    for (const outcome of ['successful', 'missing', 'errors']) {
      set(outcome, count(redirects?.outcomes?.[outcome]));
    }
    const hitRate = redirects?.cacheHitRate;
    set('cache-rate', hitRate == null ? 'N/A' : percent.format(hitRate));
    set(
      'lookups',
      redirects
        ? `across ${count(redirects.completedLookups)} completed lookups`
        : '',
    );
    for (const [service, status] of Object.entries(health)) {
      set(service, status[0].toUpperCase() + status.slice(1));
      fields[service].dataset.health = status;
    }
    freshness('counts-updated', updatedAt.counts, 'Counts updated');
    freshness('redirects-updated', updatedAt.redirects, 'Activity updated');
    freshness('health-updated', updatedAt.health, 'Last checked');
  }

  async function load() {
    if (active) return;
    active = true;
    try {
      const response = await fetch('/api/stats', {
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error('Statistics unavailable');
      lastSnapshot = await response.json();
      render(lastSnapshot);
      message.textContent =
        !lastSnapshot.counts || !lastSnapshot.redirects
          ? 'Some statistics are currently unavailable.'
          : '';
    } catch {
      message.textContent = lastSnapshot
        ? 'Refresh failed. Showing the last available snapshot.'
        : 'Statistics are unavailable. The dashboard will retry automatically.';
      if (lastSnapshot) render(lastSnapshot);
    } finally {
      active = false;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void load();
  });
  setInterval(() => {
    if (!document.hidden) void load();
  }, 30_000);
  void load();
})();
