import { describe, expect, it } from 'vitest';
import { createEggCounter, DAY_MS, HOUR_MS } from './counter';
import type { StorageLike } from './types';

function makeBackingStore(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

describe('createEggCounter', () => {
  it('allows first scene and enforces session_cap for second scene in same visit', () => {
    let now = 1_700_000_000_000;
    const store = makeBackingStore();
    const c = createEggCounter({ storageKey: 'test_eggs' }, store, () => now);

    expect(c.canPlay('home:mario')).toEqual({ allowed: true, reason: 'ok', retryAfterMs: 0 });
    c.recordPlay('home:mario', 'mario');

    const second = c.canPlay('home:pacText');
    expect(second.allowed).toBe(false);
    expect(second.reason).toBe('session_cap');
    expect(second.retryAfterMs).toBeGreaterThan(0);
    expect(c.getSnapshot().total).toBe(1);
    expect(c.getSnapshot().sessionCount).toBe(1);
  });

  it('enforces minCooldownMs across new sessions', () => {
    let now = 1_700_000_000_000;
    const store = makeBackingStore();
    const c = createEggCounter({ storageKey: 'test_eggs', minCooldownMs: 6 * HOUR_MS }, store, () => now);

    c.recordPlay('home:mario', 'mario');
    // 45 minutes later = new session (>30m idle), still inside 6h cooldown
    now += 45 * 60 * 1000;
    const res = c.canPlay('home:pacText');
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('min_cooldown');

    // 6h+ later = allowed
    now += 6 * HOUR_MS;
    expect(c.canPlay('home:pacText').allowed).toBe(true);
  });

  it('enforces rolling 24h day_cap', () => {
    let now = 1_700_000_000_000;
    const store = makeBackingStore();
    const c = createEggCounter({ storageKey: 'test_eggs', maxPerDay: 2, minCooldownMs: 6 * HOUR_MS }, store, () => now);

    c.recordPlay('home:mario', 'mario');
    now += 7 * HOUR_MS;
    expect(c.canPlay('home:pacText').allowed).toBe(true);
    c.recordPlay('home:pacText', 'pacText');

    now += 7 * HOUR_MS; // 14h since start, 2 plays in last 24h
    const third = c.canPlay('home:snake');
    expect(third.allowed).toBe(false);
    expect(third.reason).toBe('day_cap');

    // Wait until first play ages past 24h
    now += 11 * HOUR_MS;
    expect(c.canPlay('home:snake').allowed).toBe(true);
  });

  it('enforces rolling window_cap across 7 days and frees slots after expiry', () => {
    let now = 1_700_000_000_000;
    const store = makeBackingStore();
    const c = createEggCounter(
      { storageKey: 'test_eggs', maxPerWindow: 3, windowDays: 7, maxPerDay: 2, minCooldownMs: 6 * HOUR_MS, sceneCooldownDays: 30 },
      store,
      () => now,
    );

    c.recordPlay('s1', 'mario');
    now += DAY_MS;
    c.recordPlay('s2', 'pacText');
    now += DAY_MS;
    c.recordPlay('s3', 'snake');
    now += DAY_MS;

    const blocked = c.canPlay('s4');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('window_cap');

    // Jump past 7 days from s1
    now += 5 * DAY_MS;
    expect(c.canPlay('s4').allowed).toBe(true);
  });

  it('blocks repeating the same scene during sceneCooldownDays', () => {
    let now = 1_700_000_000_000;
    const store = makeBackingStore();
    const c = createEggCounter({ storageKey: 'test_eggs', sceneCooldownDays: 30 }, store, () => now);

    c.recordPlay('home:mario', 'mario');
    now += 10 * DAY_MS;
    const res = c.canPlay('home:mario');
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('scene_cooldown');

    now += 21 * DAY_MS;
    expect(c.canPlay('home:mario').allowed).toBe(true);
  });

  it('triggers finale only after finaleAfterUnique scenes and respects finaleCooldownDays', () => {
    let now = 1_700_000_000_000;
    const store = makeBackingStore();
    const c = createEggCounter({ storageKey: 'test_eggs', finaleAfterUnique: 3, finaleCooldownDays: 90 }, store, () => now);

    c.recordPlay('s1', 'mario');
    expect(c.shouldShowFinale()).toBe(false);
    now += DAY_MS;
    c.recordPlay('s2', 'pacText');
    expect(c.shouldShowFinale()).toBe(false);
    now += DAY_MS;
    c.recordPlay('s3', 'snake');
    expect(c.shouldShowFinale()).toBe(true);

    c.recordFinale();
    expect(c.shouldShowFinale()).toBe(false);

    now += 91 * DAY_MS;
    expect(c.shouldShowFinale()).toBe(true);
  });

  it('shares fresh state across multiple tabs via backing storage', () => {
    const now = 1_700_000_000_000;
    const shared = makeBackingStore();
    const tabA = createEggCounter({ storageKey: 'test_eggs' }, shared, () => now);
    const tabB = createEggCounter({ storageKey: 'test_eggs' }, shared, () => now);

    expect(tabA.canPlay('home:mario').allowed).toBe(true);
    expect(tabB.canPlay('home:pacText').allowed).toBe(true);

    tabA.recordPlay('home:mario', 'mario');
    const bAfter = tabB.canPlay('home:pacText');
    expect(bAfter.allowed).toBe(false);
    expect(bAfter.reason).toBe('session_cap');
  });

  it('recovers cleanly from corrupted JSON and throwing storage', () => {
    const now = 1_700_000_000_000;
    const corrupt = makeBackingStore({ test_eggs: '{not-valid-json' });
    const c1 = createEggCounter({ storageKey: 'test_eggs' }, corrupt, () => now);
    expect(c1.canPlay('home:mario').allowed).toBe(true);
    c1.recordPlay('home:mario', 'mario');
    expect(c1.getSnapshot().total).toBe(1);

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const c2 = createEggCounter({ storageKey: 'test_eggs' }, throwing, () => now);
    expect(c2.canPlay('home:mario').allowed).toBe(true);
    expect(() => c2.recordPlay('home:mario', 'mario')).not.toThrow();
  });

  it('reset() clears persisted state so scenes are allowed again', () => {
    const now = 1_700_000_000_000;
    const store = makeBackingStore();
    const c = createEggCounter({ storageKey: 'test_eggs' }, store, () => now);

    c.recordPlay('home:mario', 'mario');
    expect(c.canPlay('home:mario').allowed).toBe(false);

    const snap = c.reset();
    expect(snap.total).toBe(0);
    expect(snap.sessionCount).toBe(0);
    expect(c.canPlay('home:mario').allowed).toBe(true);
  });
});
