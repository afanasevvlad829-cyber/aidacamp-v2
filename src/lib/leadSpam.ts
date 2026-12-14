/**
 * leadSpam.ts — единый антиспам-классификатор заявок АйДаКемп (перенесён с codims.ru).
 *
 * Три вердикта:
 *  - `spam`       — заполнен honeypot (`hp`/`website`) — тихий 200, карточка не создаётся;
 *  - `suspicious` — бот-моторика (≥2 сигнала: быстрый ввод телефона, клики в центр кнопок,
 *                   нет движения мыши на ПК, быстрый автоскролл), аномалия токена формы,
 *                   переход с bulk-opener, прямой заход <60 с, кросс-IP дубль за 24 ч.
 *                   Карточка в CRM создаётся с пометкой `suspicious` + `spam_reason`,
 *                   Telegram приходит тихо с предупреждением, рекламные цели не стреляют;
 *  - `ok`         — обычная заявка.
 */

export type LeadVerdict = 'ok' | 'suspicious' | 'spam';

export const SUSPICIOUS_MAX_SECONDS = 60;

const BULK_OPENER_HOSTS = ['open-urls.com', 'openmultipleurl.com', 'urlopener.com', 'openallurls.com'];

function referrerHost(referrer?: string): string {
  try { return new URL(String(referrer || '')).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
}

function fromBulkOpener(lead: LeadSpamInput): boolean {
  const host = referrerHost(lead.referrer);
  return Boolean(host) && BULK_OPENER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

function isMobileDevice(deviceType?: string): boolean {
  return /iphone|ipad|android|mobile/i.test(deviceType || '');
}

export interface LeadMotorics {
  phone_fill_ms?: number | null;
  phone_input_events?: number;
  phone_pasted?: boolean;
  clicks_total?: number;
  clicks_center?: number;
  pointer_moves?: number;
  is_touch?: boolean;
  scroll_to_bottom_ms?: number | null;
}

export interface LeadSpamInput {
  hp?: string;
  website?: string;
  time_on_site?: number | null;
  referrer?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  yclid?: string;
  ysclid?: string;
  gclid?: string;
  device_type?: string;
  motor?: LeadMotorics;
  token_status?: string;
  server_elapsed_sec?: number;
  duplicate_reason?: string | null;
}

export function evaluateMotorics(lead: LeadSpamInput): string[] {
  const m = lead.motor;
  if (!m || typeof m !== 'object') return [];
  const reasons: string[] = [];

  if (typeof m.phone_fill_ms === 'number' && m.phone_fill_ms >= 0 && m.phone_fill_ms < 800 && !m.phone_pasted) {
    reasons.push(`ввод телефона ${(m.phone_fill_ms / 1000).toFixed(1)} с`);
  }

  const clicksTotal = m.clicks_total ?? 0;
  const clicksCenter = m.clicks_center ?? 0;
  if (clicksTotal >= 2 && clicksCenter / clicksTotal >= 0.9) {
    reasons.push(`клики в центр ${clicksCenter}/${clicksTotal}`);
  }

  if (!m.is_touch && !isMobileDevice(lead.device_type) && m.pointer_moves === 0 && clicksTotal >= 1) {
    reasons.push('нет движения мыши на ПК');
  }

  if (typeof m.scroll_to_bottom_ms === 'number' && m.scroll_to_bottom_ms > 0 && m.scroll_to_bottom_ms < 2000) {
    reasons.push(`автоскролл ${(m.scroll_to_bottom_ms / 1000).toFixed(1)} с`);
  }

  return reasons;
}

function hasLeadSource(lead: LeadSpamInput): boolean {
  return Boolean(
    (lead.referrer && lead.referrer.trim())
    || lead.utm_source || lead.utm_medium || lead.utm_campaign || lead.utm_content || lead.utm_term
    || lead.yclid || lead.ysclid || lead.gclid,
  );
}

/** Кросс-IP дедуп номера на 24 ч (ловит распределённый бомбер). */
export function createCrossIpDedup(windowMs = 24 * 60 * 60 * 1000, maxEntries = 2000) {
  const phones = new Map<string, { ip: string; ts: number }>();

  return function checkAndRemember(phone: string, ip: string, now = Date.now()): string | null {
    if (!ip) return null;
    for (const [k, v] of phones) {
      if (now - v.ts > windowMs) phones.delete(k);
    }
    while (phones.size > maxEntries) {
      const oldest = phones.keys().next().value;
      if (oldest === undefined) break;
      phones.delete(oldest);
    }
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (digits.length < 10) return null;
    const prev = phones.get(digits);
    phones.set(digits, { ip, ts: now });
    if (prev && prev.ip !== ip) {
      return 'повтор номера с другого IP за 24 ч';
    }
    return null;
  };
}

export function classifyLead(lead: LeadSpamInput): LeadVerdict {
  const hp = typeof lead.hp === 'string' && lead.hp.trim() !== ''
    ? lead.hp
    : (typeof lead.website === 'string' && lead.website.trim() !== '' ? lead.website : '');
  if (hp) return 'spam';
  if (fromBulkOpener(lead)) return 'suspicious';
  if (lead.duplicate_reason) return 'suspicious';

  const hasSource = hasLeadSource(lead);

  switch (lead.token_status) {
    case 'invalid':
      return 'suspicious';
    case 'replayed':
      return 'suspicious';
    case 'valid': {
      const s = lead.server_elapsed_sec;
      if (typeof s === 'number') {
        if (s < 3) return 'suspicious';
        if (!hasSource && s < SUSPICIOUS_MAX_SECONDS) return 'suspicious';
        if (typeof lead.time_on_site === 'number' && lead.time_on_site - s > 30) return 'suspicious';
      }
      break;
    }
    case 'missing':
      if (!hasSource && typeof lead.time_on_site === 'number') return 'suspicious';
      break;
  }

  if (evaluateMotorics(lead).length >= 2) return 'suspicious';

  const t = lead.time_on_site;
  if (typeof t === 'number' && t >= 0 && t < SUSPICIOUS_MAX_SECONDS && !hasSource) return 'suspicious';
  return 'ok';
}

export function suspicionNote(lead: LeadSpamInput): string {
  if (fromBulkOpener(lead)) {
    return `⚠️ Подозрение на спам: переход с ${referrerHost(lead.referrer)} (массовое открытие ссылок) — проверить номер`;
  }
  if (lead.duplicate_reason) {
    return `⚠️ Подозрение на спам: ${lead.duplicate_reason} — проверить номер`;
  }
  if (lead.token_status === 'invalid') {
    return '⚠️ Подозрение на спам: невалидный токен формы — проверить номер';
  }
  if (lead.token_status === 'replayed') {
    return '⚠️ Подозрение на спам: повторное использование токена — проверить номер';
  }
  const motorReasons = evaluateMotorics(lead);
  if (motorReasons.length >= 2) {
    return `⚠️ Подозрение на спам: бот-моторика (${motorReasons.join(', ')}) — проверить номер`;
  }
  if (lead.token_status === 'valid' && typeof lead.server_elapsed_sec === 'number') {
    const s = lead.server_elapsed_sec;
    if (s < 3) return `⚠️ Подозрение на спам: отправка за ${s} с по серверу — проверить номер`;
    if (!hasLeadSource(lead) && s < SUSPICIOUS_MAX_SECONDS) {
      return `⚠️ Подозрение на спам: ${s} сек на сайте по серверу, без источника — проверить номер`;
    }
    if (typeof lead.time_on_site === 'number' && lead.time_on_site - s > 30) {
      return `⚠️ Подозрение на спам: расхождение времени клиента и сервера (клиент ${lead.time_on_site} с, сервер ${s} с) — проверить номер`;
    }
    return `⚠️ Подозрение на спам: ${s} сек на сайте по серверу — проверить номер`;
  }
  if (lead.token_status === 'missing' && typeof lead.time_on_site === 'number') {
    return '⚠️ Подозрение на спам: нет серверного токена, без источника — проверить номер';
  }
  return `⚠️ Подозрение на спам: ${lead.time_on_site ?? '?'} сек на сайте, без источника — проверить номер`;
}
