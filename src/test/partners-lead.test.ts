import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fetchWithTimeout = vi.fn();
const sendAndataEvent = vi.fn(async (..._args: unknown[]) => undefined);

vi.mock('../lib/fetchWithTimeout', () => ({
  fetchWithTimeout: (...a: unknown[]) => fetchWithTimeout(...a),
}));
vi.mock('../lib/andata', () => ({
  sendAndataEvent: (...a: unknown[]) => sendAndataEvent(...a),
  andataDatetime: () => '2026-12-17 19:30:00',
  andataPhone: (p: string) => p,
}));

const { POST } = await import('../pages/api/lead');
const { issueLeadToken } = await import('../lib/leadToken');

function okResponse(body: unknown = { id: 8877, ok: true }) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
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
  sendAndataEvent.mockClear();
  fetchWithTimeout.mockResolvedValue(okResponse());
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', '-100500');
  vi.stubEnv('AIDAPLUS_LEADS_WEBHOOK_SECRET', 'test-secret');
  vi.stubEnv('AIDAPLUS_LEADS_WEBHOOK_URL', 'http://crm.test/api/leads/webhook');
  vi.stubEnv('LEAD_TOKEN_SECRET', 'unit-test-lead-token-secret-32chars');
  vi.stubEnv('ALLOW_RECOVERY_TEST_LEADS', '');
  vi.stubEnv('AIDAPLUS_PG_DSN', '');
  vi.stubEnv('PG_DSN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/lead — партнёрский портал владельцев баз и ДОЛ (partners_b2b)', () => {
  it('отправляет B2B-заявку в CRM АйдаПлюс, форматирует партнёрский TG-алерт и НЕ шлёт розничный Andata order_new', async () => {
    const token = issueLeadToken(Date.now() - 45_000);
    const res = await POST({
      request: request({
        name: 'Елена Сергеевна (ДОЛ Сосновый бор) [B2B База/ДОЛ]',
        contact_person: 'Елена Сергеевна, директор',
        venue_name: 'ДОЛ Сосновый бор',
        venue_capacity: 'МО, 65 км · корпус 50 мест',
        partner_track: 'Аренда корпуса / загрузка базы',
        phone: '+7 (916) 555-44-33',
        email: 'director@sosnovy-bor.ru',
        shift: 'Партнёрство B2B: Аренда корпуса / загрузка базы',
        source: 'partners_b2b',
        form_id: 'partners_b2b_hub',
        partner_notes: 'Свободен кирпичный корпус 50 мест на лето 2027',
        note_extra: '🤝 ПАРТНЁРСКИЙ ПОРТАЛ ВЛАДЕЛЬЦЕВ ЛАГЕРЕЙ И БАЗ (B2B)\nОбъект: ДОЛ Сосновый бор',
        session_ms: '45000',
        lead_token: token,
        motor: { moves: 18, keys: 32, clicks: 4, scrolls: 6, focusMs: 28000 },
      }),
    } as never);

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ ok: true, crm_id: 8877 });

    // 1. В CRM ушёл полный B2B-контекст
    const crmCall = fetchWithTimeout.mock.calls.find(
      (c) => String(c[0]) === 'http://crm.test/api/leads/webhook',
    );
    expect(crmCall).toBeDefined();
    const crmBody = JSON.parse(String((crmCall![1] as RequestInit).body));
    expect(crmBody).toMatchObject({
      site: 'aidacamp',
      source: 'partners_b2b',
      venue_name: 'ДОЛ Сосновый бор',
      email: 'director@sosnovy-bor.ru',
    });

    // 2. В Telegram ушёл выделенный B2B-заголовок, а не детская карточка с возрастом
    const tgCall = fetchWithTimeout.mock.calls.find((c) =>
      String(c[0]).includes('api.telegram.org'),
    );
    expect(tgCall).toBeDefined();
    const tgPayload = JSON.parse(String((tgCall![1] as RequestInit).body));
    expect(tgPayload.text).toContain('Партнёрская заявка: база / ДОЛ (B2B)');
    expect(tgPayload.text).toContain('ДОЛ Сосновый бор');
    expect(tgPayload.text).toContain('director@sosnovy-bor.ru');
    expect(tgPayload.text).not.toContain('👶');

    // 3. Розничное событие Andata order_new не стреляет для B2B-партнёров
    expect(sendAndataEvent).not.toHaveBeenCalled();
  });
});

describe('/partners/* — изоляция от розничных клиентов, поиска по сайту и индексации', () => {
  it('не содержит ссылок на /partners/ в Header, Footer и /legal/, закрыт через noindex/nofollow, sitemap и pagefind', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const repoRoot = path.resolve(import.meta.dirname, '../..');

    for (const rel of ['src/components/Header.astro', 'src/components/Footer.astro', 'src/pages/legal.astro']) {
      const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
      expect(content, `${rel} не должен ссылаться на /partners/`).not.toMatch(/href=["']\/partners\//);
    }

    for (const page of ['index.astro', 'arenda-bazy.astro', 'it-smena-i-platforma.astro', 'trebovaniya-i-dokumenty.astro']) {
      const content = fs.readFileSync(path.join(repoRoot, 'src/pages/partners', page), 'utf8');
      expect(content, `${page} должен иметь noindex={true}`).toContain('noindex={true}');
      expect(content, `${page} должен иметь nofollow={true}`).toContain('nofollow={true}');
      expect(content, `${page} должен быть исключён из Pagefind`).toContain('excludeFromSearch={true}');
      expect(content, `${page} main должен иметь data-pagefind-ignore`).toContain('data-pagefind-ignore="all"');
    }

    const astroCfg = fs.readFileSync(path.join(repoRoot, 'astro.config.mjs'), 'utf8');
    expect(astroCfg).toContain("!page.includes('/partners/')");
  });
});
