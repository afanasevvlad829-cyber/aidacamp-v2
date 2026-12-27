# retro-eggs — отдельный движок ретро-пасхалок

Нулевые внешние зависимости, не привязан к Astro или конкретному сайту. Папку `src/lib/retro-eggs/` можно скопировать целиком в любой из сайтов (`codims.ru`, `icepartners.ru`, `vlad-a.ru`, `aidacamp.ru`).

## Что внутри
- `types.ts` — контракты конфига, сцен, целей и счётчика.
- `counter.ts` — постоянный счётчик частоты на клиента (`localStorage` → `sessionStorage` → память):
  - не больше **1** авто-показа за визит (`maxPerSession: 1`, визит сбрасывается после 30 мин бездействия);
  - минимум **6 часов** между авто-показами (`minCooldownMs`);
  - не больше **2** авто-показов за скользящие 24 ч (`maxPerDay: 2`);
  - не больше **5** авто-показов за скользящие 7 дней (`maxPerWindow: 5`, `windowDays: 7`);
  - одна и та же сцена не повторяется **30 дней** (`sceneCooldownDays: 30`);
  - финальная шутка показывается после **3** уникальных сцен не чаще раза в **90 дней** (`finaleCooldownDays: 90`);
  - перед каждым показом состояние перечитывается из хранилища (защита от двойного запуска в нескольких вкладках).
- `scheduler.ts` — `mountRetroEggs(config)`: `IntersectionObserver`, защита `dialog[open]` / `form_interacted` / `prefers-reduced-motion` / ботов, ленивый `loadEngine()`, отладочный API `window.__retroEggs`.
- `engine.ts` — 6 сцен (`pacText`, `pacSeats`, `mario`, `tank`, `snake`, `invaders`) без зашитых селекторов сайта.
- `sprites.ts` — 31 аутентичный SVG-спрайт.
- `counter.test.ts` — unit-тесты (Vitest) всех правил лимитирования.

## Режимы URL
- Обычный прод: кнопка скрыта, пасхалки запускаются сами в рамках лимита счётчика.
- `?eggs=1` или `#eggs`: открывает тестовую панель, **обходит лимиты** и показывает состояние счётчика + кнопку «Сбросить счётчик».
- `?eggs=0`: полностью отключает движок.

## Подключение на другом сайте
```ts
import { mountRetroEggs } from './lib/retro-eggs';

mountRetroEggs({
  siteId: 'codims',
  frequency: { maxPerSession: 1, minCooldownMs: 6 * 3600_000, maxPerDay: 2, maxPerWindow: 5 },
  scenes: [
    { id: 'home:mario', egg: 'mario', observe: '#hero', delayMs: 2400, desktopOnly: true },
    { id: 'home:pacText', egg: 'pacText', observe: '#courses', delayMs: 1800 },
  ],
  targets: {
    mario: () => ({ el: document.querySelector('#hero .cta-primary'), dark: true }),
    pacText: () => ({ el: document.querySelector('#courses p'), dark: false }),
  },
  tourOrder: ['pacText', 'mario', 'snake'],
  elements: { fx, statusEl, soundCb, finaleEl },
  loadEngine: () => import('./lib/retro-eggs/engine'),
  onEvent: (name, payload) => window.trackGoal?.(name, payload),
});
```

> Важно: если сборщик использует PurgeCSS (как `scripts/prune-inline-css.mjs`), добавьте в safelist `'pixel-art'` и `/^egg-/`.
