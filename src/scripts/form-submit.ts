import { MAILRU_PIXEL_ID, YM_COUNTER } from '../data/tracking';
import { STORAGE_KEYS } from '../lib/storage';
import { collectLeadGuard, initLeadGuard } from './lead-guard';

try { initLeadGuard(); } catch { /* SSR/тесты */ }

/** Читает _ym_uid из cookie как fallback для ym_client_id */
function getYmUidCookie(): string {
  try {
    const c = document.cookie.split(';').find((s) => s.trim().startsWith('_ym_uid='));
    return c ? c.trim().split('=')[1] : '';
  } catch {
    return '';
  }
}

/**
 * getClientID асинхронный — ждём callback, затем fallback на cookie.
 * Ожидание поднято с 300 мс до 1200 мс (31.07.2026): счётчик грузится лениво,
 * за 300 мс callback обычно не успевал и почти всегда срабатывал резервный путь.
 * Промис резолвится сразу по callback — задержка возникает только в худшем случае.
 */
export function getYmClientId(): Promise<string> {
  return new Promise((resolve) => {
    try {
      const ym = (window as any).ym;
      if (typeof ym === 'function') {
        const timer = setTimeout(() => resolve(getYmUidCookie()), 1200);
        ym(YM_COUNTER, 'getClientID', (id: string) => {
          clearTimeout(timer);
          resolve(id || getYmUidCookie());
        });
        return;
      }
    } catch { /* ignore */ }
    resolve(getYmUidCookie());
  });
}

/** ubtcuid — идентификатор трекинга Andata (cookie ubtcuid) */
function getUbtcuid(): string {
  try {
    const c = document.cookie.split(';').find((s) => s.trim().startsWith('ubtcuid='));
    return c ? decodeURIComponent(c.trim().slice('ubtcuid='.length)) : '';
  } catch {
    return '';
  }
}

/**
 * domain_userid Snowplow (Andata): сначала API трекера,
 * иначе из cookie _sp_id.<hash> — первый сегмент до точки.
 */
function getDomainUserId(): string {
  try {
    const sp = (window as any).Snowplow;
    const id = sp?.getTrackerCf?.()?.getDomainUserId?.();
    if (id) return String(id);
  } catch {
    /* ignore */
  }
  try {
    const c = document.cookie
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('_sp_id.'));
    if (c) return c.slice(c.indexOf('=') + 1).split('.')[0] || '';
  } catch {
    /* ignore */
  }
  return '';
}

/** Собирает контекст атрибуции и устройства. Экспортирован 31.07.2026 —
 *  колесо фортуны шлёт тот же набор, что и обычная форма. */
export function collectContext(): Record<string, string> {
  const qs = new URLSearchParams(window.location.search);
  const pick = (k: string) => qs.get(k) || '';

  // UTM: если в URL есть — сохраняем в localStorage (переживает закрытие вкладки);
  // иначе берём сохранённые — человек мог вернуться через день после клика по рекламе
  const stored: Record<string, string> = JSON.parse(
    localStorage.getItem(STORAGE_KEYS.attribution) || '{}'
  );
  const currentUtm: Record<string, string> = {
    utm_source: pick('utm_source'),
    utm_medium: pick('utm_medium'),
    utm_campaign: pick('utm_campaign'),
    utm_content: pick('utm_content'),
    utm_term: pick('utm_term'),
    yclid: pick('yclid'),
    ysclid: pick('ysclid'),
    gclid: pick('gclid'),
  };
  if (Object.values(currentUtm).some(Boolean)) {
    localStorage.setItem(STORAGE_KEYS.attribution, JSON.stringify(currentUtm));
  }
  const attr = Object.values(currentUtm).some(Boolean) ? currentUtm : stored;

  // session_ms — время с первого открытия любой страницы сайта в сессии.
  // ac_session_start ставится в Base.astro inline-скриптом ПРИ ЗАГРУЗКЕ страницы,
  // а не здесь — иначе на первом сабмите всегда будет 0 (start пишется одновременно с измерением).
  // Резерв: если по какой-то причине отсутствует — возьмём performance.timeOrigin как минимальное приближение.
  let startMs = parseInt(sessionStorage.getItem('ac_session_start') || '0', 10);
  if (!startMs) {
    startMs = Math.floor(performance.timeOrigin || Date.now());
    sessionStorage.setItem('ac_session_start', String(startMs));
  }
  const session_ms = String(Date.now() - startMs);

  // Device detection: iPhone / iPad / Android / Desktop / Bot
  const ua = navigator.userAgent || '';
  const uaLow = ua.toLowerCase();
  let device = 'Desktop';
  if (/iphone/i.test(ua)) device = 'iPhone';
  else if (/ipad/i.test(ua) || (/macintosh/i.test(ua) && 'ontouchend' in document)) device = 'iPad';
  else if (/android/i.test(ua)) {
    device = /mobile/i.test(ua) ? 'Android phone' : 'Android tablet';
  } else if (/macintosh|mac os x/i.test(uaLow)) device = 'Mac';
  else if (/windows/i.test(uaLow)) device = 'Windows';
  else if (/linux/i.test(uaLow)) device = 'Linux';

  // Browser
  let browser = '';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/yabrowser/i.test(ua)) browser = 'Yandex Browser';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/firefox/i.test(ua)) browser = 'Firefox';
  else if (/chrome/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua)) browser = 'Safari';

  return {
    ...attr,
    landing_url: window.location.href,
    page_title: document.title,
    referrer: document.referrer,
    ubtcuid: getUbtcuid(),
    domain_userid: getDomainUserId(),
    device,
    browser,
    screen: `${screen.width}×${screen.height}`,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    language: navigator.language,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    session_ms,
  };
}

/** Submit a lead to /api/lead and fire tracking pixels */
export async function submitLead(data: {
  phone: string;
  age: string;
  name?: string;
  shift?: string;
  source?: string;
  form?: string;
  call_time?: string;
  /** Промокод, введённый в форме (канонический вид, см. data/promo.ts). */
  promo?: string;
  /** Шапка примечания для CRM/Telegram — расшифровка промокода, цена со скидкой. */
  note_extra?: string;
}): Promise<boolean> {
  (window as any).trackGoal?.('form_submit', { form: data.form || 'booking', age: data.age });

  const [ctx, ym_client_id] = await Promise.all([
    Promise.resolve(collectContext()),
    getYmClientId(),
  ]);

  let guard: Awaited<ReturnType<typeof collectLeadGuard>>;
  try {
    guard = await collectLeadGuard();
  } catch {
    return false;
  }

  try {
    const response = await fetch('/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: data.phone,
        age: data.age,
        ...(data.name ? { name: data.name } : {}),
        shift: data.shift || '',
        source: data.source || ctx.utm_source || '',
        call_time: data.call_time || '',
        // form_id раньше не отправлялся вовсе — leads_log.form_id был пуст,
        // из-за чего нельзя было понять, какая форма дала заявку (инцидент 03.07.2026)
        form_id: data.form || '',
        promo: data.promo || '',
        note_extra: data.note_extra || '',
        ...ctx,
        ...guard,
        ym_client_id,
      }),
    });
    const result = await response.json().catch(() => null) as { ok?: boolean; verdict?: 'ok' | 'suspicious' | 'spam' } | null;
    if (!response.ok || result?.ok !== true) return false;

    // Пиксель конверсии Mail.ru и чистая цель — только для неспамных заявок.
    if (result.verdict === 'spam') {
      (window as any).trackGoal?.('lead_spam', { form: data.form || 'booking' });
    } else if (result.verdict === 'suspicious') {
      (window as any).trackGoal?.('lead_suspicious', { form: data.form || 'booking' });
    } else {
      (window as any)._tmr = (window as any)._tmr || [];
      (window as any)._tmr.push({ type: 'reachGoal', id: MAILRU_PIXEL_ID, value: 6375, goal: 'lead' });
      window.dispatchEvent(new Event('sm:lead'));
    }

    return true;
  } catch {
    return false;
  }
}
