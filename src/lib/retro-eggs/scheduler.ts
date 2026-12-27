import { createEggCounter, formatCounterSnapshot } from './counter';
import type { EggName, EngineModule, RetroEggsConfig, RetroEggsHandle } from './types';

function hasBotUA(): boolean {
  if (typeof navigator === 'undefined') return true;
  return Boolean(navigator.webdriver) || /bot|crawl|spider|headless|lighthouse/i.test(navigator.userAgent || '');
}

function prefersReducedMotion(): boolean {
  return Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Mounts the standalone retro easter eggs scheduler on any page.
 *
 * - `?eggs=0` disables everything and removes host DOM nodes.
 * - `?eggs=1` or `#eggs` activates test mode (bypasses frequency caps).
 * - Production auto-mode respects persistent per-client frequency caps
 *   stored in localStorage (with sessionStorage/in-memory fallback),
 *   re-checked right before playing for multi-tab safety.
 */
export function mountRetroEggs(config: RetroEggsConfig): RetroEggsHandle {
  const params = new URLSearchParams(window.location.search);
  const isDisabled = params.get('eggs') === '0';
  const isTestMode = params.get('eggs') === '1' || window.location.hash.toLowerCase() === '#eggs';
  const desktopMinWidth = config.desktopMinWidth ?? 640;
  const formKey = config.formInteractedKey ?? 'form_interacted';
  const counter = createEggCounter({
    storageKey: `${config.siteId}_eggs_v1`,
    ...config.frequency,
  });

  let enginePromise: Promise<EngineModule> | null = null;
  let destroyed = false;
  let autoBusy = false;
  const observers: IntersectionObserver[] = [];
  const dwellTimers = new Set<number>();

  const emit = (name: string, payload?: Record<string, unknown>) => {
    try {
      config.onEvent?.(name, payload);
    } catch {
      /* analytics callback must never break page */
    }
  };

  const getEngine = (): Promise<EngineModule> => {
    if (!enginePromise) {
      enginePromise = config.loadEngine().then((mod) => {
        mod.initEngine({
          fx: config.elements.fx,
          statusEl: config.elements.statusEl,
          soundCb: config.elements.soundCb,
          finaleEl: config.elements.finaleEl,
          targets: config.targets,
          desktopMinWidth,
        });
        return mod;
      });
    }
    return enginePromise;
  };

  const canPlayDom = (): boolean => {
    if (destroyed || document.hidden) return false;
    if (document.querySelector('dialog[open]')) return false;
    try {
      if (sessionStorage.getItem(formKey) === '1') return false;
    } catch {
      /* ignore */
    }
    return true;
  };

  const onFocusIn = (ev: Event) => {
    const t = ev.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) {
      try {
        sessionStorage.setItem(formKey, '1');
      } catch {
        /* ignore */
      }
    }
  };

  const run = async (name: EggName, opts: { auto?: boolean } = {}): Promise<void> => {
    if (isDisabled || destroyed) return;
    emit('egg_play', { egg: name, auto: Boolean(opts.auto) });
    const mod = await getEngine();
    await mod.runEgg(name, opts);
  };

  const runTour = async (): Promise<void> => {
    if (isDisabled || destroyed) return;
    const mod = await getEngine();
    await mod.runTour(config.tourOrder);
    emit('egg_tour_done', { site: config.siteId });
  };

  const stop = (): void => {
    if (!enginePromise) return;
    void enginePromise.then((mod) => {
      mod.hideFinale();
      mod.resetAll();
    });
  };

  const destroy = (): void => {
    destroyed = true;
    observers.forEach((o) => o.disconnect());
    observers.length = 0;
    dwellTimers.forEach((t) => clearTimeout(t));
    dwellTimers.clear();
    document.removeEventListener('focusin', onFocusIn);
    stop();
  };

  const startAutoMode = () => {
    if (destroyed || isDisabled || isTestMode) return;
    if (prefersReducedMotion() || hasBotUA()) return;

    document.addEventListener('focusin', onFocusIn, { passive: true });

    for (const scene of config.scenes) {
      const target = document.querySelector(scene.observe);
      if (!target) continue;
      if (scene.desktopOnly && window.innerWidth < desktopMinWidth) continue;

      const preCheck = counter.canPlay(scene.id);
      if (!preCheck.allowed) {
        emit('egg_skipped', { scene: scene.id, reason: preCheck.reason });
        continue;
      }

      const ratio = scene.ratio ?? 0.35;
      const delayMs = scene.delayMs ?? 1800;
      let dwell: number | null = null;

      const obs = new IntersectionObserver(
        (entries) => {
          const e = entries[0];
          if (!e) return;
          if (e.isIntersecting && e.intersectionRatio >= ratio) {
            if (dwell !== null) return;
            dwell = window.setTimeout(async () => {
              if (dwell !== null) {
                dwellTimers.delete(dwell);
                dwell = null;
              }
              if (autoBusy || !canPlayDom()) return;
              if (scene.desktopOnly && window.innerWidth < desktopMinWidth) return;

              // Re-read fresh storage right before playing (multi-tab safe!)
              const check = counter.canPlay(scene.id);
              if (!check.allowed) {
                obs.disconnect();
                emit('egg_skipped', { scene: scene.id, reason: check.reason });
                return;
              }

              autoBusy = true;
              obs.disconnect();
              try {
                const mod = await getEngine();
                // Double-check again after async lazy import
                const lateCheck = counter.canPlay(scene.id);
                if (!lateCheck.allowed || !canPlayDom()) {
                  emit('egg_skipped', { scene: scene.id, reason: lateCheck.allowed ? 'dom_busy' : lateCheck.reason });
                  return;
                }
                counter.recordPlay(scene.id, scene.egg);
                emit('egg_auto_play', { scene: scene.id, egg: scene.egg });
                await mod.runEgg(scene.egg, { auto: true });

                if (counter.shouldShowFinale()) {
                  counter.recordFinale();
                  mod.showFinale();
                  emit('egg_finale_shown', { site: config.siteId });
                  config.onFinale?.();
                }
              } finally {
                autoBusy = false;
              }
            }, delayMs);
            dwellTimers.add(dwell);
          } else if (dwell !== null) {
            clearTimeout(dwell);
            dwellTimers.delete(dwell);
            dwell = null;
          }
        },
        { threshold: [0, ratio, Math.min(1, ratio + 0.25)] },
      );

      obs.observe(target);
      observers.push(obs);
    }
  };

  if (!isDisabled && !isTestMode) {
    const boot = () => {
      const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
      if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(startAutoMode, { timeout: 3000 });
      else window.setTimeout(startAutoMode, 1500);
    };
    if (document.readyState === 'complete') boot();
    else window.addEventListener('load', boot, { once: true });
  }

  config.elements.finaleEl?.querySelector('.ef-close')?.addEventListener('click', () => {
    void getEngine().then((mod) => mod.hideFinale());
  });

  const handle: RetroEggsHandle = {
    isTestMode,
    isDisabled,
    run,
    runTour,
    stop,
    getStats: () => counter.getSnapshot(),
    formatStats: () => formatCounterSnapshot(counter.getSnapshot()),
    resetCounter: () => {
      counter.reset();
      emit('egg_counter_reset', { site: config.siteId });
    },
    destroy,
  };

  (window as unknown as { __retroEggs?: RetroEggsHandle }).__retroEggs = handle;
  return handle;
}
