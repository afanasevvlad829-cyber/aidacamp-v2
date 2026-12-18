/**
 * Тесты приёма заявок — src/pages/api/lead.ts.
 *
 * Почему они здесь, а не рядом с эндпоинтом: Astro считает роутом всё под
 * `src/pages`, и на билде пытается отрендерить тестовый файл, импортируя
 * vitest вне раннера. Инцидент 16.07.2026 (PR #952) уронил деплой и следом
 * два независимых PR, смерженных на уже сломанный dev.
 *
 * Что проверяем: критический путь заявки. Ошибка здесь — это потерянная
 * заявка, то есть прямые деньги. Внешние вызовы (AidaPlus CRM, Telegram, Andata)
 * замоканы; Postgres не трогается сам — без PG_DSN функции дедупа и лога
 * возвращаются раньше обращения к базе.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fetchWithTimeout = vi.fn();
vi.mock('../lib/fetchWithTimeout', () => ({ fetchWithTimeout: (...a: unknown[]) => fetchWithTimeout(...a) }));
vi.mock('../lib/andata', () => ({
  sendAndataEvent: vi.fn(async () => undefined),
  andataDatetime: () => '2026-09-08 12:00:00',
  andataPhone: (p: string) => p,
}));

const { POST } = await import('../pages/api/lead');

/** Ответ AidaPlus/Telegram по умолчанию — успешный. */
function okResponse(body: unknown = { id: 12345 }) {
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
}

function request(body: Record<string, unknown>) {
  return new Request('https://aidacamp.ru/api/lead', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'vitest' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  fetchWithTimeout.mockReset();
  fetchWithTimeout.mockResolvedValue(okResponse());
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', '-100500');
  vi.stubEnv('AIDAPLUS_LEADS_WEBHOOK_SECRET', 'test-secret');
  vi.stubEnv('AIDAPLUS_LEADS_WEBHOOK_URL', 'http://crm.test/api/leads/webhook');
  vi.stubEnv('ALLOW_RECOVERY_TEST_LEADS', '');
  // Без DSN дедуп и запись в PG выходят до обращения к базе — тесты не трогают Postgres.
  vi.stubEnv('AIDAPLUS_PG_DSN', '');
  vi.stubEnv('PG_DSN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/lead — валидация телефона', () => {
  it('отклоняет номер короче 10 цифр — иначе в CRM поедет мусор', async () => {
    const res = await POST({ request: request({ phone: '+7 999 12' }) } as never);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: 'invalid_phone' });
  });

  it('отклоняет пустой телефон', async () => {
    const res = await POST({ request: request({ phone: '' }) } as never);
    expect(res.status).toBe(400);
  });

  it('принимает номер с любым форматированием — считаются только цифры', async () => {
    const res = await POST({ request: request({ phone: '+7 (968) 808-64-55', shift: '1 смена' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });
});

describe('POST /api/lead — тестовые заявки', () => {
  it('обычный номер ИДЁТ в CRM — контроль, что проверка ниже не ложно-зелёная', async () => {
    await POST({ request: request({ phone: '+79688086455', shift: '1 смена' }) } as never);
    const urls = fetchWithTimeout.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u === 'http://crm.test/api/leads/webhook')).toBe(true);
  });

  it('номер из диапазона +7999000XXXX не создаёт лид в CRM', async () => {
    // Удалить тестовый лид из AlfaCRM нельзя — customer/delete там нет
    // (проверено 28.08.2026), поэтому они не должны туда попадать вовсе.
    const res = await POST({ request: request({ phone: '+7 999 000 12 34' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, test: true });
    const urls = fetchWithTimeout.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('/api/leads/webhook'))).toBe(false);
  });

  it('явный recovery-тест с флагом окружения создаёт карточку с тестовым номером', async () => {
    vi.stubEnv('ALLOW_RECOVERY_TEST_LEADS', 'true');
    const res = await POST({ request: request({
      phone: '+79990000000',
      recovery_test: 'leads-20261107',
    }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, crm_id: 12345 });
  });

  it('form_id=health_smoke тоже помечается тестовой', async () => {
    const res = await POST({ request: request({ phone: '+79688086455', form_id: 'health_smoke' }) } as never);
    expect(await res.json()).toMatchObject({ ok: true, test: true });
  });
});

describe('POST /api/lead — устойчивость критического пути', () => {
  it('не подтверждает заявку, если CRM недоступна', async () => {
    fetchWithTimeout.mockRejectedValue(new Error('ECONNREFUSED'));
    const res = await POST({ request: request({ phone: '+79688086455', shift: '2 смена' }) } as never);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, error: 'crm_unavailable' });
  });

  it('без токена Telegram подтверждает уже созданную карточку CRM', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    vi.stubEnv('TELEGRAM_CHAT_ID', '');
    const res = await POST({ request: request({ phone: '+79688086455' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, tg: false, crm_id: 12345 });
  });

  it('битый JSON не роняет эндпоинт', async () => {
    const bad = new Request('https://aidacamp.ru/api/lead', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{не json',
    });
    const res = await POST({ request: bad } as never);
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it('показывает блок мессенджеров и тихо помечает пустой номер как вероятного бота', async () => {
    fetchWithTimeout.mockImplementation(async (url: string) => {
      if (url.includes('crm.test')) {
        return okResponse({
          id: 54321,
          presence: { whatsapp: 'no', telegram: 'no', max: 'unknown', telegram_username: null },
          antibot: { suspicious: false, spam_reason: null, empty_presence: true },
        });
      }
      return okResponse();
    });
    const res = await POST({
      request: request({
        phone: '+79779702819',
        shift: '1 смена',
        utm_source: 'yandex',
      }),
    } as never);
    expect(res.status).toBe(200);
    const tgCall = fetchWithTimeout.mock.calls.find(([u]) => String(u).includes('api.telegram.org'));
    expect(tgCall).toBeTruthy();
    const tgPayload = JSON.parse(String((tgCall?.[1] as RequestInit).body));
    expect(tgPayload.disable_notification).toBe(true);
    expect(tgPayload.text).toContain('Мессенджеры:');
    expect(tgPayload.text).toContain('<s>WhatsApp</s>');
    expect(tgPayload.text).toContain('высокая вероятность бота');
  });
});
