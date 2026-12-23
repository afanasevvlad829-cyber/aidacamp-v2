/**
 * session-map.ts — путь посетителя: клики, видимость разделов, время и шаги формы.
 * Значения полей, телефоны и имена НЕ собираются: только факт заполнения и длина. Отправка — на /api/sm (прокси сайта).
 * Версия страницы (pver) = хэш структуры DOM без текста: меняется вёрстка — меняется версия; цена в тексте — нет.
 * Локальные/LAN-хосты не шлют данные; для проверки на стенде: ?sm_test=1 (события помечаются test).
 */
import { markedSection, trackedAction, trackSectionViews } from './session-map-behavior';

const ENDPOINT = '/api/sm';
const METRIKA_COUNTER = 96499295;
const SITE = 'aidacamp';
const MAX_EVENTS = 300;
const FLUSH_MS = 3000;
const VISIBLE_SAMPLE_MS = 30000;

const BOT = /bot|spider|crawl|slurp|fetcher|yadirect|yandexmetrika|yandexdirect|lighthouse|headless|pagespeed|preview|facebookexternalhit|mediapartners/i;

function rnd(): string {
  const a = new Uint8Array(8);
  (crypto as Crypto).getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
function store(kind: 'local' | 'session', key: string, val?: string): string | null {
  try {
    const s = kind === 'local' ? localStorage : sessionStorage;
    if (val !== undefined) s.setItem(key, val);
    return s.getItem(key);
  } catch { return null; }
}

function isPrivateHost(h: string): boolean {
  h = h.toLowerCase().replace(/\.$/, '');
  return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '[::1]' || h === '0.0.0.0' ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || location.protocol === 'file:';
}

function deviceClass(): 'mobile' | 'tablet' | 'desktop' {
  const w = window.innerWidth;
  return w < 640 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';
}

/** Хэш структуры: теги, id, классы (без текста и данных). Нестабильные части отбрасываются. */
function structHash(): string {
  const parts: string[] = [];
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'LINK', 'META', 'TEMPLATE']);
  const walk = (el: Element, depth: number) => {
    if (depth > 14 || skip.has(el.tagName.toUpperCase()) || el.id === 'ag-root') return;
    const cls = (el.getAttribute('class') || '').split(/\s+/).filter((c) => c && !/^(is-|has-|js-|active|open|show|hidden|visible|astro-)/.test(c)).sort().join('.');
    parts.push(`${depth}${el.tagName.toLowerCase()}${el.id && !/\d{4,}/.test(el.id) ? '#' + el.id : ''}${cls ? '.' + cls : ''}`);
    for (const k of Array.from(el.children)) walk(k, depth + 1);
  };
  if (document.body) walk(document.body, 0);
  let h = 2166136261;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16) + '-' + parts.length.toString(16);
}

/** Устойчивый селектор: data-t > id > тег + осмысленные классы, до 4 уровней вверх. */
function selectorOf(el: Element): string {
  const out: string[] = [];
  let cur: Element | null = el;
  for (let i = 0; cur && cur !== document.body && i < 4; i++, cur = cur.parentElement) {
    const t = cur.getAttribute('data-t');
    if (t) { out.unshift(`[data-t="${t}"]`); break; }
    if (cur.id && !/\d{4,}/.test(cur.id)) { out.unshift('#' + cur.id); break; }
    const cls = (cur.getAttribute('class') || '').split(/\s+/).filter((c) => c && !/^(is-|has-|js-|active|open|show|astro-)/.test(c)).slice(0, 2).join('.');
    out.unshift(cur.tagName.toLowerCase() + (cls ? '.' + cls : ''));
  }
  return out.join('>').slice(0, 160);
}

/** Текст кнопки/ссылки без длинных цифр (телефоны и коды маскируются). */
function labelOf(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return '';
  const raw = ((el as HTMLElement).innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
  return raw.replace(/\d{4,}/g, '#').slice(0, 40);
}

function start(): void {
  const test = /[?&]sm_test=1/.test(location.search) || store('session', 'sm_test') === '1';
  if (test) store('session', 'sm_test', '1');
  const ua = navigator.userAgent || '';
  if (BOT.test(ua) || (navigator as any).webdriver === true) return;
  if (isPrivateHost(location.hostname) && !test) return;
  if ((window as any).ym_disable96499295 && !test) return;

  // посетитель (90 дней в localStorage) и сессия (30 минут без действий)
  const vid = store('local', 'sm_vid') || store('local', 'sm_vid', rnd()) || rnd();
  const now = Date.now();
  let sid = store('session', 'sm_sid');
  const last = Number(store('session', 'sm_last') || 0);
  if (!sid || now - last > 30 * 60 * 1000) sid = store('session', 'sm_sid', rnd()) || rnd();
  const touch = () => store('session', 'sm_last', String(Date.now()));
  touch();

  let metrikaClientId = '';
  const queue: any[] = [];
  let sent = 0;
  let pver = '';
  const viewId = rnd();
  const page = () => location.pathname.slice(0, 300);
  const armOf = (): string => {
    const w = (window as any).__agArm;
    if (typeof w === 'string' && w) return w;
    const m = document.cookie.match(/(?:^|; )codims_ab=([a-z]+)/);
    return m ? m[1] : '';
  };

  function push(e: Record<string, unknown>, touchSession = true): void {
    if (sent + queue.length >= MAX_EVENTS) return;
    queue.push({ ts: Date.now(), page: page(), pver, dev: deviceClass(), view_id: viewId, ...e });
    if (touchSession) touch();
  }

  function flush(beacon = false): void {
    if (!queue.length) return;
    const events = queue.splice(0, 100);
    const body = JSON.stringify({ v: 1, vid, sid, arm: armOf(), test: test ? 1 : 0, metrika_counter: METRIKA_COUNTER, metrika_client_id: metrikaClientId, events });
    sent += events.length;
    try {
      if (beacon && navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: 'application/json' }))) return;
      fetch(ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
    } catch { /* аналитика не должна ломать сайт */ }
  }

  // ClientID появляется асинхронно после загрузки Метрики; отправляем его той же сессией.
  function requestMetrikaClientId(attempt = 0): void {
    if ((window as any)[`ym_disable${METRIKA_COUNTER}`]) return;
    const ym = (window as any).ym;
    if (typeof ym !== 'function') {
      if (attempt < 10) setTimeout(() => requestMetrikaClientId(attempt + 1), 500);
      return;
    }
    try {
      ym(METRIKA_COUNTER, 'getClientID', (value: unknown) => {
        const id = String(value ?? '');
        if (!/^\d{1,30}$/.test(id) || metrikaClientId) return;
        metrikaClientId = id;
        push({ t: 'identity' });
      });
    } catch { /* Метрика недоступна: события кликов всё равно собираются */ }
  }
  requestMetrikaClientId();

  // Модуль запускается после разбора DOM; не ждём загрузки ассетов, чтобы не терять короткие визиты.
  let pvSent = false;
  const sendPv = () => {
    if (pvSent) return;
    pvSent = true;
    pver = structHash();
    const sectionsTracked = trackSectionViews((view) => push({ t: 'section_view', ...view }, false));
    const q = new URLSearchParams(location.search);
    push({
      t: 'pv', site: SITE, sections_tracked: sectionsTracked, vw: window.innerWidth, vh: window.innerHeight,
      dpr: Math.round((window.devicePixelRatio || 1) * 10) / 10,
      doc_h: document.documentElement.scrollHeight, ref: (document.referrer || '').replace(/[?#].*$/, '').slice(0, 200),
      utm: ['utm_source', 'utm_medium', 'utm_campaign'].map((k) => q.get(k) || '').join('|').replace(/^\|+$/, ''),
    });
  };
  const scheduleSendPv = () => {
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(sendPv, { timeout: 2500 });
    else setTimeout(sendPv, 800);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleSendPv, { once: true });
  else scheduleSendPv();

  // клики: позиция относительно элемента (0..1), чтобы ложиться на любую ширину экрана
  let recent: { x: number; y: number; t: number }[] = [];
  document.addEventListener('click', (ev) => {
    const tgt = ev.target as Element | null;
    if (!tgt || !(tgt as Element).closest) return;
    const el = tgt.closest('a,button,input,select,textarea,label,summary,[role="button"],[data-t],[data-sm-action]') || tgt;
    const r = el.getBoundingClientRect();
    const interactive = el !== tgt || el.matches('a,button,input,select,textarea,label,summary,[role="button"],[data-t],[data-sm-action]');
    const d = {
      t: 'click', sel: selectorOf(el), tag: el.tagName.toLowerCase(), txt: labelOf(el),
      action: trackedAction(el), section: markedSection(el),
      rx: r.width ? Math.round(((ev.clientX - r.left) / r.width) * 100) / 100 : 0,
      ry: r.height ? Math.round(((ev.clientY - r.top) / r.height) * 100) / 100 : 0,
      x: Math.round(ev.pageX), y: Math.round(ev.pageY), vw: window.innerWidth, doc_h: document.documentElement.scrollHeight,
      href: el.tagName === 'A' ? ((el as HTMLAnchorElement).getAttribute('href') || '').replace(/[?#].*$/, '').slice(0, 120) : undefined,
      dead: interactive ? undefined : 1,
    };
    const tnow = Date.now();
    recent = recent.filter((c) => tnow - c.t < 700 && Math.hypot(c.x - ev.pageX, c.y - ev.pageY) < 40);
    recent.push({ x: ev.pageX, y: ev.pageY, t: tnow });
    push(d);
    if (recent.length >= 3) { push({ t: 'rage', sel: d.sel, x: d.x, y: d.y }); recent = []; }
    if (el.tagName === 'A') flush(true); // возможный уход со страницы
  }, true);

  // прокрутка: максимальная глубина, события на 10% шагах
  let maxDepth = 0;
  const onScroll = () => {
    const h = document.documentElement.scrollHeight - window.innerHeight;
    if (h <= 0) return;
    const p = Math.min(100, Math.round((window.scrollY / h) * 100 / 10) * 10);
    if (p > maxDepth) { maxDepth = p; push({ t: 'scroll', d: p }); }
  };
  window.addEventListener('scroll', onScroll, { passive: true });

  // формы: только факт и длина, значения не читаются
  const fieldKey = (f: Element) => ((f.getAttribute('name') || f.getAttribute('id') || f.getAttribute('type') || f.tagName) as string).slice(0, 30);
  document.addEventListener('focusin', (e) => {
    const f = e.target as HTMLInputElement | null;
    if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) push({ t: 'field', a: 'focus', f: fieldKey(f) });
  });
  document.addEventListener('focusout', (e) => {
    const f = e.target as HTMLInputElement | null;
    if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) push({ t: 'field', a: 'blur', f: fieldKey(f), len: (f.value || '').length, ok: f.checkValidity ? (f.checkValidity() ? 1 : 0) : undefined });
  });
  document.addEventListener('submit', (e) => push({ t: 'submit', f: fieldKey(e.target as Element) }), true);

  // шаги окна возраста/целей (посылает age-gate.ts), подтверждённый лид и ошибки
  window.addEventListener('sm:step', (e) => push({ t: 'step', s: String((e as CustomEvent).detail || '').slice(0, 30) }));
  window.addEventListener('sm:lead', () => { push({ t: 'lead' }); flush(); });
  window.addEventListener('error', (e) => push({ t: 'err', m: String(e.message || '').slice(0, 120), src: String(e.filename || '').replace(/[?#].*$/, '').slice(-60), ln: e.lineno }));

  // Накопленное время видимой вкладки. Снимки времени объединяются по view_id.
  let visMs = 0;
  let visSince = document.visibilityState === 'visible' ? performance.now() : null;
  let lastVisibleSample: number | null = null;
  function saveVisibleTime(type: 'dwell' | 'leave', stop = false): void {
    if (visSince === null) return;
    const elapsed = Math.round(visMs + performance.now() - visSince);
    if (stop) { visMs = elapsed; visSince = null; }
    if (elapsed === lastVisibleSample) return;
    sendPv();
    push({ t: type, vis_ms: elapsed, vis_s: Math.round(elapsed / 1000), depth: maxDepth }, false);
    lastVisibleSample = elapsed;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveVisibleTime('leave', true);
      flush(true);
    } else if (visSince === null) visSince = performance.now();
  });
  window.addEventListener('pagehide', () => { saveVisibleTime('leave', true); flush(true); });
  window.addEventListener('pageshow', () => {
    if (visSince === null && document.visibilityState === 'visible') visSince = performance.now();
  });
  setInterval(() => saveVisibleTime('dwell'), VISIBLE_SAMPLE_MS);
  setInterval(() => flush(false), FLUSH_MS);
}

try { start(); } catch { /* ничего не ломаем */ }

export {};
