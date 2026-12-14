import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { issueLeadToken, verifyLeadToken } from '../lib/leadToken';
import { getSmartCaptchaConfig, verifySmartCaptchaToken } from '../lib/smartcaptcha';
import { classifyLead, evaluateMotorics, suspicionNote } from '../lib/leadSpam';

const fetchWithTimeout = vi.fn();
vi.mock('../lib/fetchWithTimeout', () => ({ fetchWithTimeout: (...a: unknown[]) => fetchWithTimeout(...a) }));
vi.mock('../lib/andata', () => ({
  sendAndataEvent: vi.fn(async () => undefined),
  andataDatetime: () => '2026-12-14 12:00:00',
  andataPhone: (p: string) => p,
}));

const { GET, POST } = await import('../pages/api/lead');

function okResponse(body: unknown = { id: 777 }) {
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
}

function makeReq(body: Record<string, unknown>, ip = '') {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'vitest' };
  if (ip) headers['x-forwarded-for'] = ip;
  return new Request('https://aidacamp.ru/api/lead', {
    method: 'POST',
    headers,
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
  vi.stubEnv('AIDAPLUS_PG_DSN', '');
  vi.stubEnv('PG_DSN', '');
  vi.stubEnv('SMARTCAPTCHA_CLIENT_KEY', '');
  vi.stubEnv('SMARTCAPTCHA_SERVER_KEY', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('leadToken', () => {
  it('validates issued token, rejects replay and forged signature', () => {
    const store = new Map<string, number>();
    const t0 = 1_750_000_000_000;
    const tok = issueLeadToken(t0);
    const v1 = verifyLeadToken(tok, { nowMs: t0 + 70_000, replayStore: store });
    expect(v1).toEqual({ status: 'valid', elapsedSec: 70 });
    expect(verifyLeadToken(tok, { nowMs: t0 + 75_000, replayStore: store }).status).toBe('replayed');
    expect(verifyLeadToken(`${tok}x`, { nowMs: t0 + 10_000, replayStore: store }).status).toBe('invalid');
  });
});

describe('smartcaptcha', () => {
  it('disabled without keys, validates when keys set, fails open on network error', async () => {
    expect(getSmartCaptchaConfig({}).enabled).toBe(false);
    expect(await verifySmartCaptchaToken('', '1.1.1.1', { env: {} })).toEqual({ ok: true, status: 'disabled' });

    const env = { SMARTCAPTCHA_CLIENT_KEY: 'pub', SMARTCAPTCHA_SERVER_KEY: 'sec' };
    expect((await verifySmartCaptchaToken('', '1.1.1.1', { env })).ok).toBe(false);
    expect(
      (await verifySmartCaptchaToken('good', '1.1.1.1', {
        env,
        fetchImpl: async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }),
      })).status,
    ).toBe('ok');
    expect(
      (await verifySmartCaptchaToken('bad', '1.1.1.1', {
        env,
        fetchImpl: async () => new Response(JSON.stringify({ status: 'failed' }), { status: 200 }),
      })).ok,
    ).toBe(false);
    expect(
      (await verifySmartCaptchaToken('any', '1.1.1.1', {
        env,
        fetchImpl: async () => { throw new Error('timeout'); },
      })).ok,
    ).toBe(true);
  });
});

describe('leadSpam + /api/lead integration', () => {
  it('GET /api/lead returns v1 token and null captchaSiteKey when disabled', async () => {
    const res = await GET({} as never);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const json = await res.json();
    expect(json.token).toMatch(/^v1\./);
    expect(json.captchaSiteKey).toBeNull();
  });

  it('drops honeypot silently without calling CRM or Telegram', async () => {
    const res = await POST({ request: makeReq({ phone: '+79688086455', hp: 'http://spam.test' }) } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, crm_id: null, verdict: 'spam' });
    expect(fetchWithTimeout).not.toHaveBeenCalled();
  });

  it('rejects missing smart_token with 400 when SmartCaptcha keys are configured', async () => {
    vi.stubEnv('SMARTCAPTCHA_CLIENT_KEY', 'ysc1_pub');
    vi.stubEnv('SMARTCAPTCHA_SERVER_KEY', 'ysc2_sec');
    const res = await POST({ request: makeReq({ phone: '+79688086455' }) } as never);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: 'captcha_failed', captchaRequired: true });
    expect(fetchWithTimeout).not.toHaveBeenCalled();
  });

  it('flags bot motorics (clicks dead-center + no mouse + fast phone) as suspicious and notifies CRM + silent TG', async () => {
    const motor = {
      phone_fill_ms: 400,
      phone_pasted: false,
      clicks_total: 3,
      clicks_center: 3,
      pointer_moves: 0,
      is_touch: false,
      scroll_to_bottom_ms: 1100,
    };
    expect(evaluateMotorics({ device_type: 'Windows', motor }).length).toBe(4);
    expect(classifyLead({ device_type: 'Windows', motor, time_on_site: 95, referrer: 'https://yandex.ru' })).toBe('suspicious');
    expect(suspicionNote({ device_type: 'Windows', motor })).toContain('клики в центр 3/3');

    const res = await POST({
      request: makeReq({
        phone: '+79688086499',
        shift: '1 смена',
        device: 'Windows',
        referrer: 'https://yandex.ru/',
        session_ms: '95000',
        motor,
        lead_token: issueLeadToken(Date.now() - 95_000),
      }),
    } as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, verdict: 'suspicious', crm_id: 777 });

    const crmCall = fetchWithTimeout.mock.calls.find((c) => String(c[0]) === 'http://crm.test/api/leads/webhook');
    expect(crmCall).toBeTruthy();
    const crmBody = JSON.parse(String(crmCall?.[1]?.body));
    expect(crmBody.suspicious).toBe(true);
    expect(crmBody.spam_reason).toContain('бот-моторика');
    expect(crmBody.lead_token).toBeUndefined();

    const tgCall = fetchWithTimeout.mock.calls.find((c) => String(c[0]).includes('api.telegram.org'));
    expect(tgCall).toBeTruthy();
    const tgBody = JSON.parse(String(tgCall?.[1]?.body));
    expect(tgBody.disable_notification).toBe(true);
    expect(tgBody.text).toContain('Подозрение на спам');
  });
});
