export const prerender = false;
import type { APIRoute } from 'astro';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { sendAndataEvent, andataDatetime, andataPhone } from '../../lib/andata';
import { allShifts } from '../../data/shifts';
import { readVisitorId } from '../../lib/attribution/cookie';
import { fetchWithTimeout } from '../../lib/fetchWithTimeout';
import { getPool } from '../../lib/db';

// Таймауты на внешние вызовы критического пути заявки: зависший внешний сервис
// не должен вешать приём заявки. Ошибка таймаута ловится существующими try/catch.
const TELEGRAM_TIMEOUT_MS = 5000;
const AIDAPLUS_WEBHOOK_TIMEOUT_MS = 4000;

/** Цена выбранной смены в рублях по её названию (для Andata order_value) */
function shiftPrice(shift: string): number | undefined {
  const s = (shift || '').trim().toLowerCase();
  if (!s) return undefined;
  const found =
    allShifts.find((x) => x.name.trim().toLowerCase() === s) ||
    allShifts.find((x) => s.includes(x.name.trim().toLowerCase()));
  if (!found) return undefined;
  const n = parseInt(String(found.price).replace(/\D/g, ''), 10);
  return Number.isNaN(n) ? undefined : n;
}

const LEADS_DIR = '/var/www/aidacamp-dev/leads';

async function saveLead(lead: Record<string, unknown>) {
  try {
    await mkdir(LEADS_DIR, { recursive: true });
    const line = JSON.stringify({ ...lead, ts: new Date().toISOString() }) + '\n';
    await appendFile(join(LEADS_DIR, 'leads.jsonl'), line);
  } catch {
    // filesystem backup is best-effort
  }
}

export async function saveLeadToPg(
  body: Record<string, string>,
  extra: { ip: string; userAgent: string; crmId: number | null; visitorId: string | null; duplicateOf?: number | null },
) {
  const pool = getPool();
  if (!pool) return;
  try {
    const values = [
      body.phone || null, body.age || null, body.shift || null, body.source || null,
      body.utm_source || null, body.utm_medium || null, body.utm_campaign || null,
      body.utm_content || null, body.utm_term || null,
      body.yclid || null, body.ysclid || null, body.gclid || null,
      body.landing_url || null, body.page_title || null, body.referrer || null,
      body.form_id || null, body.ym_client_id || null,
      body.screen || null, body.viewport || null, body.language || null,
      body.tz || null,
      body.session_ms ? parseInt(body.session_ms, 10) : null,
      extra.crmId, extra.ip || null, extra.userAgent || null, JSON.stringify(body),
      extra.visitorId || null,
    ];
    const insert = (withDup: boolean) => pool.query(
      `INSERT INTO leads_log (
        phone, age, shift, source,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term,
        yclid, ysclid, gclid,
        landing_url, page_title, referrer,
        form_id, ym_client_id,
        screen, viewport, language, tz, session_ms,
        crm_id, ip, user_agent, raw, visitor_id${withDup ? ', duplicate_of' : ''}
      ) VALUES (
        $1,$2,$3,$4,
        $5,$6,$7,$8,$9,
        $10,$11,$12,
        $13,$14,$15,
        $16,$17,
        $18,$19,$20,$21,$22,
        $23,$24,$25,$26,$27${withDup ? ',$28' : ''}
      )`,
      withDup ? [...values, extra.duplicateOf ?? null] : values,
    );
    try {
      await insert(true);
    } catch {
      // колонка duplicate_of ещё не создана (миграция не применена) — пишем без неё,
      // чтобы не терять лог заявок; см. scripts/leads-log-duplicate-of-migration.sql
      await insert(false);
    }
  } catch {
    // best-effort — не блокируем ответ
  }
}

/**
 * Переходный период (25.08.2026, владелец: «пиши сразу в оба потока») — параллельно
 * с созданием лида в старой AlfaCRM отправляем ту же заявку
 * в новую aidaplus CRM, чтобы «Новые лиды» там видели её сразу, без ожидания
 * ночного моста AlfaCRM→aidaplus. Best-effort: секрет/сеть недоступны — не блокируем
 * заявку, она всё равно есть в AlfaCRM/Telegram/ФС/PG.
 */
export async function sendToAidaplus(body: Record<string, string>, crmId: number | null): Promise<number | null> {
  const secret = process.env.AIDAPLUS_LEADS_WEBHOOK_SECRET;
  const url = process.env.AIDAPLUS_LEADS_WEBHOOK_URL || 'https://aidaplus.ru/api/leads/webhook';
  if (!secret) {
    console.error('[lead] AIDAPLUS_LEADS_WEBHOOK_SECRET is not configured');
    return null;
  }
  try {
    const response = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Leads-Secret': secret },
      // crm_id — 26.08.2026, см. LeadsWebhookController: карточка заводится сразу
      // под этим id, чтобы ночной мост AlfaCRM→aidaplus её обновил, а не задвоил.
      body: JSON.stringify({ site: 'aidacamp', crm_id: crmId ?? undefined, ...body }),
    }, AIDAPLUS_WEBHOOK_TIMEOUT_MS);
    const data = await response.json().catch(() => null) as { id?: number | string; error?: string } | null;
    const id = typeof data?.id === 'number' ? data.id
      : typeof data?.id === 'string' && data.id ? Number(data.id) : null;
    if (!response.ok || !Number.isInteger(id) || id! <= 0) {
      console.error(`[lead] AidaPlus webhook failed: HTTP ${response.status}, id missing`);
      return null;
    }
    return id;
  } catch (error) {
    console.error('[lead] AidaPlus webhook request failed:', error instanceof Error ? error.message : String(error));
    return null;
  }
}

/**
 * Фолбэк атрибуции: последний размеченный визит этого браузера из таблицы visits.
 * Визиты пишутся server-side из логов nginx (scripts/attribution/visits_ingest.py),
 * поэтому переживают адблок и очистку localStorage. Возвращает только метки,
 * пустой объект — если визитов нет или БД недоступна (best-effort, лид не блокируем).
 */
async function lookupVisitAttribution(visitorId: string | null): Promise<Record<string, string>> {
  const pool = getPool();
  if (!pool || !visitorId) return {};
  try {
    const r = await pool.query(
      `SELECT utm_source, utm_medium, utm_campaign, utm_content, utm_term, yclid, ysclid, gclid
       FROM visits
       WHERE visitor_id = $1
         AND coalesce(utm_source, yclid, ysclid, gclid) IS NOT NULL
       ORDER BY ts DESC LIMIT 1`,
      [visitorId],
    );
    const row = r.rows[0] || {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) if (v) out[k] = String(v);
    return out;
  } catch {
    return {};
  }
}

/**
 * Дубль заявки: та же смена и тот же телефон (по цифрам) за последние 5 минут.
 * Дублем считается только запись с карточкой в CRM (crm_id IS NOT NULL): упавшая
 * на CRM заявка (crm_id NULL) не должна блокировать ретрай — иначе клиент получит
 * duplicate:true без лида в CRM.
 * При недоступном PG дедуп отключается — принять заявку важнее, чем отсечь дубль.
 */
async function findRecentDuplicate(
  phoneDigits: string,
  shift: string,
): Promise<{ id: number; crmId: number | null } | null> {
  // Смоук-тесты (+7999000XXXX) шлют один номер многократно — для них дедуп выключен
  if (phoneDigits.startsWith('7999000')) return null;
  const pool = getPool();
  if (!pool) return null;
  try {
    const { rows } = await pool.query(
      `SELECT id, crm_id FROM leads_log
       WHERE regexp_replace(coalesce(phone, ''), '\\D', '', 'g') = $1
         AND coalesce(shift, '') = $2
         AND crm_id IS NOT NULL
         AND ts > now() - interval '5 minutes'
       ORDER BY id DESC
       LIMIT 1`,
      [phoneDigits, shift],
    );
    return rows[0] ? { id: rows[0].id, crmId: rows[0].crm_id ?? null } : null;
  } catch {
    return null;
  }
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildTgText(body: Record<string, string>, crmId?: number | null): string {
  const {
    phone, age, shift, source,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term,
    yclid, ysclid, gclid,
    landing_url, page_title, referrer,
    ym_client_id,
    device, browser,
    screen, viewport, language, tz, session_ms,
  } = body;

  const isReferral = source === 'refer';
  const isWaitlist = body.form_id === 'shifts_book_waitlist';
  const lines: string[] = [];

  // Заголовок
  lines.push(
    isWaitlist ? '⏳ <b>Заявка в лист ожидания!</b>'
      : isReferral ? '🎁 <b>Реферальная заявка!</b>'
      : '🎯 <b>Новая заявка АйДаКемп</b>'
  );
  lines.push('');

  // Контакт
  if (body.name) lines.push(`🙋 <b>${esc(body.name)}</b>`);
  lines.push(`📞 <b>${esc(phone)}</b>  |  👶 ${esc(age) || '—'}  |  🏕 ${esc(shift) || '—'}`);
  if (body.call_time) lines.push(`⏰ Позвонить: <b>${esc(body.call_time)}</b>`);
  // Промокод виден менеджеру сразу в шапке: по нему считается скидка и трансфер,
  // а не только в примечании CRM.
  if (body.promo) lines.push(`🎫 Промокод: <b>${esc(body.promo)}</b>`);
  if (isReferral) lines.push('→ Отправить мерч тому кто поделился!');
  lines.push('');

  // Источник
  const hasSource = utm_source || utm_medium || utm_campaign || utm_term || yclid || ysclid || gclid || referrer;
  if (hasSource) {
    lines.push('<b>📍 Источник:</b>');
    if (utm_source)   lines.push(`  source: <code>${esc(utm_source)}</code>`);
    if (utm_medium)   lines.push(`  medium: <code>${esc(utm_medium)}</code>`);
    if (utm_campaign) lines.push(`  campaign: <code>${esc(utm_campaign)}</code>`);
    if (utm_content)  lines.push(`  content: <code>${esc(utm_content)}</code>`);
    if (utm_term)     lines.push(`  ключ: <code>${esc(utm_term)}</code>`);
    if (yclid)        lines.push(`  yclid: <code>${esc(yclid)}</code>`);
    if (ysclid)       lines.push(`  ysclid: <code>${esc(ysclid)}</code>`);
    if (gclid)        lines.push(`  gclid: <code>${esc(gclid)}</code>`);
    if (referrer)     lines.push(`  реферер: <code>${esc(String(referrer).slice(0, 80))}</code>`);
    lines.push('');
  }

  // Поведение
  lines.push('<b>🌐 Поведение:</b>');
  if (page_title)  lines.push(`  страница: ${esc(page_title)}`);
  if (landing_url) lines.push(`  URL: <code>${esc(String(landing_url).slice(0, 100))}</code>`);
  if (session_ms) {
    const sec = Math.round(Number(session_ms) / 1000);
    lines.push(`  время на сайте: ${sec} сек`);
  }
  lines.push('');

  // Устройство
  if (screen || viewport || language || tz || device) {
    lines.push('<b>💻 Устройство:</b>');
    if (device) {
      const browserPart = browser ? ` · ${esc(browser)}` : '';
      lines.push(`  <b>${esc(device)}</b>${browserPart}`);
    }
    if (screen && viewport) lines.push(`  экран: ${esc(screen)} | viewport: ${esc(viewport)}`);
    if (language) lines.push(`  язык: ${esc(language)}${tz ? ` | tz: ${esc(tz)}` : ''}`);
    lines.push('');
  }

  // IDs
  const hasIds = ym_client_id || crmId;
  if (hasIds) {
    lines.push('<b>🆔 IDs:</b>');
    if (ym_client_id) lines.push(`  Метрика: <code>${esc(ym_client_id)}</code>`);
    if (crmId)        lines.push(`  CRM: <b>#${crmId}</b>`);
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const body: Record<string, string> = await request.json();
    const { phone, age, shift, source } = body;

    // Валидация телефона — минимум 10 цифр
    const digits = (phone || '').replace(/\D/g, '');
    if (digits.length < 10) {
      return new Response(JSON.stringify({ ok: false, error: 'invalid_phone' }), { status: 400 });
    }

    // Тестовые/проверочные заявки (диапазон +7999000XXXX и health-check) —
    // уведомление в TG уходит беззвучно и с пометкой, чтобы не дёргать
    // менеджеров (владелец 28.08.2026).
    const allowRecoveryTest = process.env.ALLOW_RECOVERY_TEST_LEADS === 'true'
      && body.recovery_test === 'leads-20261107';
    const isTestLead = !allowRecoveryTest
      && (digits.startsWith('7999000') || body.form_id === 'health_smoke');

    // Извлекаем IP и User-Agent для логирования
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || request.headers.get('x-real-ip')
      || '';
    const userAgent = request.headers.get('user-agent') || '';

    // Атрибуция: если форма пришла без меток (клик по рекламе был раньше, на другой
    // странице/в другой день), восстанавливаем их из визитов ДО записи в CRM/TG/PG —
    // тогда lead_source_id, заметка CRM и уведомление получают настоящий источник.
    const visitorId = readVisitorId(request);
    if (!(body.utm_source || body.yclid || body.ysclid || body.gclid)) {
      Object.assign(body, await lookupVisitAttribution(visitorId));
    }

    // Дедуп: повторная заявка с тем же телефоном и сменой за 5 минут — идемпотентный 200
    // без второго лида в CRM, TG и Andata (инцидент 03.07.2026: crm 5235/5236 от одного клиента)
    const dup = await findRecentDuplicate(digits, shift || '');
    if (dup) {
      await saveLead({ ...body, duplicate_of: dup.id });
      await saveLeadToPg(body, {
        ip, userAgent, crmId: null, visitorId, duplicateOf: dup.id,
      });
      return new Response(
        JSON.stringify({ ok: true, duplicate: true, crm_id: dup.crmId }),
        { status: 200 },
      );
    }

    // Always save to filesystem first (backup)
    await saveLead(body);

    const token  = process.env.TELEGRAM_BOT_TOKEN  || import.meta.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID    || import.meta.env.TELEGRAM_CHAT_ID;

    // АйдаПлюс — единственная действующая CRM. В отличие от прежнего
    // best-effort вызова, ждём её id до ответа: успех без карточки теряет лид.
    const crmId = isTestLead ? null : await sendToAidaplus(body, null);

    // PG лог (best-effort)
    await saveLeadToPg(body, { ip, userAgent, crmId, visitorId });

    if (!isTestLead && !crmId) {
      return new Response(
        JSON.stringify({ ok: false, error: 'crm_unavailable' }),
        { status: 502, headers: { 'Content-Type': 'application/json' } },
      );
    }

    // Andata — событие order_new. Fire-and-forget: НЕ ждём ответ и НЕ блокируем
    // путь заявки (у sendAndataEvent есть свой таймаут и он не бросает исключений).
    // Шлём только если CRM создал заказ — чтобы order_id == customer_id
    // и cron смог связать будущую оплату (order_paid) с этим визитом.
    if (crmId) {
      void sendAndataEvent({
        eventName: 'order_new',
        source: 'aidacamp-site',
        ubtcuid: body.ubtcuid,
        domainid: body.domain_userid,
        data: {
          order_id: crmId,
          order_date_create: andataDatetime(),
          age_child: body.age || undefined,
          order_value: shiftPrice(body.shift || ''),
          input_phone: andataPhone(body.phone),
          input_email: body.email || undefined,
          ym_uid: body.ym_client_id || undefined,
        },
      });
    }

    // Тестовая заявка: в TG не шлём вообще (владелец 28.08.2026 — сперва
    // «беззвучно», затем «телеграм тоже удаляй»). След остаётся в PG-логе
    // leads_log и файловом бэкапе, этого достаточно для проверки пути.
    if (isTestLead) {
      return new Response(JSON.stringify({ ok: true, test: true, tg: false }), { status: 200 });
    }

    // Telegram — дополнительный канал. Карточка уже создана в CRM, поэтому
    // отсутствие токена не превращает принятую заявку в HTTP 500.
    if (!token || !chatId) {
      return new Response(JSON.stringify({ ok: true, tg: false, crm_id: crmId }), { status: 200 });
    }

    const text = buildTgText(body, crmId);

    let tgData: any;
    try {
      const res = await fetchWithTimeout(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
      }, TELEGRAM_TIMEOUT_MS);
      tgData = await res.json();
    } catch {
      // Telegram не ответил (таймаут/сеть). Заявка уже сохранена в PG/CRM/ФС —
      // не роняем ответ клиенту из-за недоставленного уведомления.
      return new Response(JSON.stringify({ ok: true, tg: false, crm_id: crmId }), { status: 200 });
    }

    if (!tgData.ok) {
      return new Response(JSON.stringify({ ok: true, tg: false, crm_id: crmId }), { status: 200 });
    }

    return new Response(JSON.stringify({ ok: true, crm_id: crmId }), { status: 200 });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500 });
  }
};
