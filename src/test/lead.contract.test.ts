/**
 * Контрактные тесты POST /api/lead — src/pages/api/lead.ts.
 *
 * Путь файла — src/test/, а не src/pages/api/lead.contract.test.ts: Astro
 * считает роутом всё под `src/pages`, и `scripts/guard-static-rules.sh`
 * (шаг 2 в `npm run build`) роняет билд на *.test.ts там — инцидент
 * 16.07.2026 (PR #952). См. также шапку api-lead.test.ts.
 *
 * В отличие от api-lead.test.ts, здесь PG-пул МОКАН через getPool() из
 * src/lib/db.ts — чтобы проверить контракт дедупликации (дубль = запись
 * с crm_id IS NOT NULL) и сохранение заявки в leads_log без реальной базы.
 * Сеть (AidaPlus CRM webhook, Telegram) мокана через fetchWithTimeout —
 * реальных запросов нет.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fetchWithTimeout = vi.fn();
const poolQuery = vi.fn();
const getPool = vi.fn();

vi.mock('../lib/fetchWithTimeout', () => ({ fetchWithTimeout: (...a: unknown[]) => fetchWithTimeout(...a) }));
vi.mock('../lib/andata', () => ({
  sendAndataEvent: vi.fn(async () => undefined),
  andataDatetime: () => '2026-11-19 12:00:00',
  andataPhone: (p: string) => p,
}));
vi.mock('../lib/db', () => ({
  getPool: () => getPool(),
  query: vi.fn(async () => null),
  withDbClient: vi.fn(async () => null),
  withDbTransaction: vi.fn(async () => null),
}));

const { POST } = await import('../pages/api/lead');

const CRM_URL = 'http://crm.test/api/leads/webhook';

/** Ответ fetch-обёртки по умолчанию — успешный. */
function okJson(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
}

/** Все внешние вызовы идут через один fetchWithTimeout — различаем по URL. */
function stubFetch({ crmBody = { id: 12345 } as unknown, tgBody = { ok: true }, tgThrows = false } = {}) {
  fetchWithTimeout.mockImplementation(async (url: unknown) => {
    if (String(url).includes('api.telegram.org')) {
      if (tgThrows) throw new Error('ECONNREFUSED');
      return okJson(tgBody);
    }
    return okJson(crmBody);
  });
}

function request(body: Record<string, unknown>) {
  return new Request('https://aidacamp.ru/api/lead', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'vitest' },
    body: JSON.stringify(body),
  });
}

/** Вызовы pool.query, у которых SQL — INSERT в leads_log. */
const insertCalls = () =>
  poolQuery.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO leads_log'));

beforeEach(() => {
  fetchWithTimeout.mockReset();
  stubFetch();
  getPool.mockReset();
  poolQuery.mockReset();
  // Пул «есть», но по умолчанию ни дублей, ни визитов не находит.
  getPool.mockReturnValue({ query: poolQuery });
  poolQuery.mockResolvedValue({ rows: [] });
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', '-100500');
  vi.stubEnv('AIDAPLUS_LEADS_WEBHOOK_SECRET', 'test-secret');
  vi.stubEnv('AIDAPLUS_LEADS_WEBHOOK_URL', CRM_URL);
  vi.stubEnv('ALLOW_RECOVERY_TEST_LEADS', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/lead — контракт', () => {
  it('невалидные данные → 4xx', async () => {
    const res = await POST({ request: request({ phone: '+7 999 12', shift: '1 смена' }) } as never);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: 'invalid_phone' });
    // И в базу, и наружу ничего не уходит.
    expect(insertCalls()).toHaveLength(0);
    expect(fetchWithTimeout).not.toHaveBeenCalled();
  });

  it('успех с crm_id → ok:true + crm_id в ответе', async () => {
    const res = await POST({ request: request({ phone: '+79688086455', shift: '1 смена' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, crm_id: 12345 });
    const urls = fetchWithTimeout.mock.calls.map((c) => String(c[0]));
    expect(urls).toContain(CRM_URL);
    expect(urls.some((u) => u.includes('api.telegram.org'))).toBe(true);
  });

  it('дедуп: свежая запись с crm_id блокирует повтор (идемпотентный 200, без второго лида)', async () => {
    poolQuery
      .mockResolvedValueOnce({ rows: [{ id: 42, crm_id: 777 }] }) // SELECT дублей
      .mockResolvedValue({ rows: [] });                          // INSERT лога

    const res = await POST({ request: request({ phone: '+79688086455', shift: '2 смена' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, duplicate: true, crm_id: 777 });

    // Контракт: дубль ищется ТОЛЬКО среди записей с карточкой в CRM.
    const [dedupSql] = poolQuery.mock.calls[0];
    expect(String(dedupSql)).toContain('crm_id IS NOT NULL');

    // Повторный лид в CRM/TG не уходит; заявка только логируется с duplicate_of.
    const urls = fetchWithTimeout.mock.calls.map((c) => String(c[0]));
    expect(urls).not.toContain(CRM_URL);
    const [, params] = insertCalls().at(-1)!;
    expect(params[22]).toBeNull(); // crm_id у лога дубля
    expect(params[27]).toBe(42);   // duplicate_of = id свежей записи
  });

  it('дедуп: запись с crm_id NULL НЕ блокирует ретрай', async () => {
    // PG вернёт пустой rows — записи с crm_id NULL отсекает сам фильтр
    // `crm_id IS NOT NULL` в SELECT (проверено выше). Ретрай идёт в CRM.
    const res = await POST({ request: request({ phone: '+79688086455', shift: '2 смена' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, crm_id: 12345 });
    const urls = fetchWithTimeout.mock.calls.map((c) => String(c[0]));
    expect(urls).toContain(CRM_URL);
  });

  it('нет crm_id → 502 crm_unavailable, но заявка сохранена в leads_log', async () => {
    stubFetch({ crmBody: { error: 'crm down' } }); // вебхук ответил без id
    const res = await POST({ request: request({ phone: '+79688086455', shift: '3 смена' }) } as never);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, error: 'crm_unavailable' });

    // Заявка всё равно записана — saveLeadToPg идёт до проверки crmId.
    expect(insertCalls().length).toBeGreaterThan(0);
    const [, params] = insertCalls().at(-1)!;
    expect(params[0]).toBe('+79688086455'); // phone
    expect(params[22]).toBeNull();          // crm_id NULL — не мешает будущему ретраю
  });

  it('Telegram недоступен → ok:true, tg:false (заявка не теряется)', async () => {
    stubFetch({ tgThrows: true });
    const res = await POST({ request: request({ phone: '+79688086455' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, tg: false, crm_id: 12345 });
  });
});
