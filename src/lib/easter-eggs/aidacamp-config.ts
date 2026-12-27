import type { EggName, EngineTargets, FrequencyConfig, SceneRule } from '../retro-eggs';

export type EggPage = 'home' | 'aktsii';

export const AIDACAMP_EGG_FREQUENCY: Partial<FrequencyConfig> = {
  storageKey: 'aidacamp_eggs_v1',
  maxPerSession: 1,
  minCooldownMs: 6 * 60 * 60 * 1000,
  maxPerDay: 2,
  maxPerWindow: 5,
  windowDays: 7,
  sceneCooldownDays: 30,
  sessionIdleResetMs: 30 * 60 * 1000,
  finaleAfterUnique: 3,
  finaleCooldownDays: 90,
};

function isVis(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return r.width > 12 && r.height > 10 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0;
}

export function buildAidacampTargets(page: EggPage): EngineTargets {
  return {
    pacText: () => {
      const pickLong = (sel: string) =>
        (Array.from(document.querySelectorAll(sel)).find((e) => isVis(e) && (e.textContent || '').trim().length > 40) as
          | HTMLElement
          | undefined) || null;
      const el =
        page === 'home'
          ? pickLong('#shifts p') || pickLong('#economy p') || (document.querySelector('#hero h1') as HTMLElement | null)
          : pickLong('section[data-hero-bg] p') || (document.querySelector('h1') as HTMLElement | null);
      return {
        el,
        dark: page === 'aktsii' || Boolean(el?.closest('#hero')),
        label: 'Пэкман · ест абзац',
      };
    },
    pacSeats: () => {
      const candidates = Array.from(document.querySelectorAll('#shifts .flex, #shifts span, #shifts a')).filter(isVis);
      const el =
        candidates.find(
          (e) => /Бронь/i.test(e.textContent || '') && /₽/.test(e.textContent || '') && e.getBoundingClientRect().height < 64,
        ) ||
        candidates.find((e) => /Бронь|мест|осталось/i.test(e.textContent || '') && (e.textContent || '').length < 40) ||
        (Array.from(document.querySelectorAll('span')).find((e) => isVis(e) && /10-я за/.test(e.textContent || '')) as
          | HTMLElement
          | undefined) ||
        null;
      return {
        el,
        dark: Boolean(el?.closest('[data-hero-bg]')),
        label: 'Пэкман · наличие мест',
      };
    },
    mario: () => {
      const el =
        (Array.from(document.querySelectorAll('#hero .hero-shift-link--primary, #hero a.hero-shift-link')).find(
          (e) => isVis(e) && e.getBoundingClientRect().width >= 120,
        ) as HTMLElement | undefined) ||
        (Array.from(document.querySelectorAll('#shifts a, #shifts button')).find(
          (e) => isVis(e) && /Забронировать|Выбрать/i.test(e.textContent || ''),
        ) as HTMLElement | undefined) ||
        null;
      return {
        el,
        dark: Boolean(el?.closest('#hero')),
        label: 'Марио · по кнопке',
      };
    },
    tank: () => {
      const el =
        (Array.from(document.querySelectorAll('#shifts .line-through')).find((e) => isVis(e) && /₽/.test(e.textContent || '')) as
          | HTMLElement
          | undefined) ||
        (Array.from(document.querySelectorAll('#shifts [data-dynamic-price], #shifts span')).find(
          (e) => isVis(e) && /₽/.test(e.textContent || '') && e.children.length === 0,
        ) as HTMLElement | undefined) ||
        null;
      return { el, label: 'Танчик · по старой цене' };
    },
    snake: () => {
      const el =
        page === 'home'
          ? (Array.from(document.querySelectorAll('#stay article')).find(isVis) as HTMLElement | undefined) || null
          : (Array.from(document.querySelectorAll('#merch-open, img[src*="merch-hoodie"]')).find(isVis) as
              | HTMLElement
              | undefined) || null;
      return { el, label: 'Змейка · цветная аркада' };
    },
    invaders: () => {
      const el =
        (Array.from(document.querySelectorAll('section[data-hero-bg] .rounded-full')).find(
          (e) => isVis(e) && /10-я за/.test(e.textContent || ''),
        ) as HTMLElement | undefined) || null;
      return { el, label: 'Space Invaders (1978)' };
    },
  };
}

export function getAidacampScenes(page: EggPage): SceneRule[] {
  if (page === 'home') {
    return [
      { id: 'home:mario', egg: 'mario', observe: '#hero', delayMs: 2400, desktopOnly: true },
      { id: 'home:pacText', egg: 'pacText', observe: '#shifts', delayMs: 1800 },
      { id: 'home:snake', egg: 'snake', observe: '#stay', delayMs: 2000 },
    ];
  }
  return [
    { id: 'aktsii:invaders', egg: 'invaders', observe: 'section[data-hero-bg]', delayMs: 1600, desktopOnly: true },
    { id: 'aktsii:pacText', egg: 'pacText', observe: 'section[data-hero-bg]', delayMs: 1800 },
    { id: 'aktsii:snake', egg: 'snake', observe: '#merch-open', delayMs: 2200 },
  ];
}

export function getAidacampTour(page: EggPage): EggName[] {
  return page === 'home' ? ['pacText', 'pacSeats', 'mario', 'tank', 'snake'] : ['invaders', 'pacText', 'snake'];
}
