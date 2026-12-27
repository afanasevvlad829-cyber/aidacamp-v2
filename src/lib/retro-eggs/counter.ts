import type {
  CounterDecision,
  CounterSnapshot,
  CounterState,
  EggName,
  FrequencyConfig,
  StorageLike,
} from './types';

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_FREQUENCY: FrequencyConfig = {
  storageKey: 'retro_eggs_state_v1',
  maxPerSession: 1,
  maxPerDay: 2,
  maxPerWindow: 5,
  windowDays: 7,
  minCooldownMs: 6 * HOUR_MS,
  sceneCooldownDays: 30,
  sessionIdleResetMs: 30 * 60 * 1000,
  finaleAfterUnique: 3,
  finaleCooldownDays: 90,
};

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function isUsableStorage(store: StorageLike | null | undefined): store is StorageLike {
  if (!store) return false;
  const probe = '__retro_eggs_probe__';
  try {
    store.setItem(probe, '1');
    const ok = store.getItem(probe) === '1';
    store.removeItem(probe);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Picks localStorage -> sessionStorage -> in-memory fallback.
 * Never throws in private browsing or restricted iframes.
 */
export function createSafeStorage(): StorageLike {
  if (typeof window !== 'undefined') {
    try {
      if (isUsableStorage(window.localStorage)) return window.localStorage;
    } catch {
      /* blocked */
    }
    try {
      if (isUsableStorage(window.sessionStorage)) return window.sessionStorage;
    } catch {
      /* blocked */
    }
  }
  return createMemoryStorage();
}

function makeSessionId(now: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${now.toString(36)}-${rand}`;
}

function emptyState(now: number): CounterState {
  return {
    v: 1,
    total: 0,
    events: [],
    scenes: {},
    sessionId: makeSessionId(now),
    sessionCount: 0,
    sessionLastTs: now,
    lastRunTs: 0,
    finaleLastTs: 0,
    finaleCount: 0,
  };
}

export interface EggCounter {
  config: FrequencyConfig;
  canPlay(sceneId: string): CounterDecision;
  recordPlay(sceneId: string, egg: EggName): CounterSnapshot;
  shouldShowFinale(): boolean;
  recordFinale(): CounterSnapshot;
  getSnapshot(): CounterSnapshot;
  reset(): CounterSnapshot;
}

export function createEggCounter(
  overrides: Partial<FrequencyConfig> = {},
  storage?: StorageLike,
  nowFn: () => number = () => Date.now(),
): EggCounter {
  const config: FrequencyConfig = { ...DEFAULT_FREQUENCY, ...overrides };
  const store = storage ?? createSafeStorage();
  const windowMs = config.windowDays * DAY_MS;
  const sceneCooldownMs = config.sceneCooldownDays * DAY_MS;
  const finaleCooldownMs = config.finaleCooldownDays * DAY_MS;
  const retainMs = Math.max(windowMs, sceneCooldownMs, 30 * DAY_MS);

  const readState = (now: number): CounterState => {
    try {
      const raw = store.getItem(config.storageKey);
      if (!raw) return emptyState(now);
      const parsed = JSON.parse(raw) as Partial<CounterState> | null;
      if (!parsed || parsed.v !== 1 || typeof parsed !== 'object') return emptyState(now);

      const events = Array.isArray(parsed.events)
        ? parsed.events.filter(
            (e): e is { id: string; egg: EggName; ts: number } =>
              Boolean(e) && typeof e.id === 'string' && typeof e.egg === 'string' && typeof e.ts === 'number' && Number.isFinite(e.ts),
          )
        : [];
      const scenes: Record<string, number> = {};
      if (parsed.scenes && typeof parsed.scenes === 'object') {
        for (const [k, v] of Object.entries(parsed.scenes)) {
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) scenes[k] = v;
        }
      }

      const lastSessionTs = typeof parsed.sessionLastTs === 'number' && Number.isFinite(parsed.sessionLastTs) ? parsed.sessionLastTs : 0;
      const expiredSession = lastSessionTs <= 0 || now - lastSessionTs >= config.sessionIdleResetMs;

      return {
        v: 1,
        total: typeof parsed.total === 'number' && Number.isFinite(parsed.total) && parsed.total >= 0 ? parsed.total : 0,
        events,
        scenes,
        sessionId: expiredSession || typeof parsed.sessionId !== 'string' || !parsed.sessionId ? makeSessionId(now) : parsed.sessionId,
        sessionCount: expiredSession
          ? 0
          : typeof parsed.sessionCount === 'number' && Number.isFinite(parsed.sessionCount) && parsed.sessionCount >= 0
            ? parsed.sessionCount
            : 0,
        sessionLastTs: expiredSession ? now : lastSessionTs,
        lastRunTs: typeof parsed.lastRunTs === 'number' && Number.isFinite(parsed.lastRunTs) ? parsed.lastRunTs : 0,
        finaleLastTs: typeof parsed.finaleLastTs === 'number' && Number.isFinite(parsed.finaleLastTs) ? parsed.finaleLastTs : 0,
        finaleCount: typeof parsed.finaleCount === 'number' && Number.isFinite(parsed.finaleCount) && parsed.finaleCount >= 0 ? parsed.finaleCount : 0,
      };
    } catch {
      return emptyState(now);
    }
  };

  const prune = (state: CounterState, now: number): CounterState => {
    const cutoff = now - retainMs;
    const events = state.events.filter((e) => e.ts >= cutoff);
    return { ...state, events };
  };

  const writeState = (state: CounterState): void => {
    try {
      store.setItem(config.storageKey, JSON.stringify(state));
    } catch {
      /* quota exceeded or blocked — ignore silently */
    }
  };

  const countSince = (state: CounterState, sinceTs: number): number =>
    state.events.reduce((acc, e) => (e.ts >= sinceTs ? acc + 1 : acc), 0);

  const oldestInWindow = (state: CounterState, sinceTs: number): number | null => {
    let min: number | null = null;
    for (const e of state.events) {
      if (e.ts >= sinceTs && (min === null || e.ts < min)) min = e.ts;
    }
    return min;
  };

  const toSnapshot = (state: CounterState, now: number): CounterSnapshot => {
    const dayCount = countSince(state, now - DAY_MS);
    const windowCount = countSince(state, now - windowMs);
    const candidates: number[] = [];

    if (state.lastRunTs > 0 && now - state.lastRunTs < config.minCooldownMs) {
      candidates.push(state.lastRunTs + config.minCooldownMs);
    }
    if (state.sessionCount >= config.maxPerSession) {
      candidates.push(state.sessionLastTs + config.sessionIdleResetMs);
    }
    if (dayCount >= config.maxPerDay) {
      const oldestDay = oldestInWindow(state, now - DAY_MS);
      if (oldestDay !== null) candidates.push(oldestDay + DAY_MS);
    }
    if (windowCount >= config.maxPerWindow) {
      const oldestWin = oldestInWindow(state, now - windowMs);
      if (oldestWin !== null) candidates.push(oldestWin + windowMs);
    }

    const nextAllowedAt = candidates.length ? Math.max(...candidates) : now;

    return {
      total: state.total,
      uniqueScenes: Object.keys(state.scenes).length,
      sessionCount: state.sessionCount,
      maxPerSession: config.maxPerSession,
      dayCount,
      maxPerDay: config.maxPerDay,
      windowCount,
      maxPerWindow: config.maxPerWindow,
      windowDays: config.windowDays,
      lastRunTs: state.lastRunTs,
      nextAllowedAt,
      finaleCount: state.finaleCount,
      finaleLastTs: state.finaleLastTs,
      scenes: { ...state.scenes },
    };
  };

  const canPlay = (sceneId: string): CounterDecision => {
    const now = nowFn();
    const state = readState(now);

    const lastSceneTs = state.scenes[sceneId] ?? 0;
    if (lastSceneTs > 0 && now - lastSceneTs < sceneCooldownMs) {
      return {
        allowed: false,
        reason: 'scene_cooldown',
        retryAfterMs: lastSceneTs + sceneCooldownMs - now,
      };
    }

    if (state.sessionCount >= config.maxPerSession) {
      return {
        allowed: false,
        reason: 'session_cap',
        retryAfterMs: Math.max(0, state.sessionLastTs + config.sessionIdleResetMs - now),
      };
    }

    if (state.lastRunTs > 0 && now - state.lastRunTs < config.minCooldownMs) {
      return {
        allowed: false,
        reason: 'min_cooldown',
        retryAfterMs: state.lastRunTs + config.minCooldownMs - now,
      };
    }

    const dayCount = countSince(state, now - DAY_MS);
    if (dayCount >= config.maxPerDay) {
      const oldestDay = oldestInWindow(state, now - DAY_MS) ?? now;
      return {
        allowed: false,
        reason: 'day_cap',
        retryAfterMs: Math.max(0, oldestDay + DAY_MS - now),
      };
    }

    const windowCount = countSince(state, now - windowMs);
    if (windowCount >= config.maxPerWindow) {
      const oldestWin = oldestInWindow(state, now - windowMs) ?? now;
      return {
        allowed: false,
        reason: 'window_cap',
        retryAfterMs: Math.max(0, oldestWin + windowMs - now),
      };
    }

    return { allowed: true, reason: 'ok', retryAfterMs: 0 };
  };

  const recordPlay = (sceneId: string, egg: EggName): CounterSnapshot => {
    const now = nowFn();
    const state = prune(readState(now), now);
    state.total += 1;
    state.sessionCount += 1;
    state.sessionLastTs = now;
    state.lastRunTs = now;
    state.scenes[sceneId] = now;
    state.events.push({ id: sceneId, egg, ts: now });
    writeState(state);
    return toSnapshot(state, now);
  };

  const shouldShowFinale = (): boolean => {
    const now = nowFn();
    const state = readState(now);
    const unique = Object.keys(state.scenes).length;
    if (unique < config.finaleAfterUnique) return false;
    if (state.finaleLastTs > 0 && now - state.finaleLastTs < finaleCooldownMs) return false;
    return true;
  };

  const recordFinale = (): CounterSnapshot => {
    const now = nowFn();
    const state = prune(readState(now), now);
    state.finaleLastTs = now;
    state.finaleCount += 1;
    writeState(state);
    return toSnapshot(state, now);
  };

  const getSnapshot = (): CounterSnapshot => {
    const now = nowFn();
    return toSnapshot(prune(readState(now), now), now);
  };

  const reset = (): CounterSnapshot => {
    try {
      store.removeItem(config.storageKey);
    } catch {
      /* ignore */
    }
    const now = nowFn();
    return toSnapshot(emptyState(now), now);
  };

  return { config, canPlay, recordPlay, shouldShowFinale, recordFinale, getSnapshot, reset };
}

export function formatCounterSnapshot(snap: CounterSnapshot): string {
  const parts = [
    `Сессия: ${snap.sessionCount}/${snap.maxPerSession}`,
    `24ч: ${snap.dayCount}/${snap.maxPerDay}`,
    `${snap.windowDays}д: ${snap.windowCount}/${snap.maxPerWindow}`,
    `Сцен: ${snap.uniqueScenes}`,
    `Финал: ${snap.finaleCount > 0 ? 'был' : 'нет'}`,
  ];
  return parts.join(' · ');
}
