/**
 * smartcaptcha.ts — серверная проверка токена Yandex SmartCaptcha для АйДаКемп.
 *
 * Включается автоматически при наличии SMARTCAPTCHA_CLIENT_KEY и SMARTCAPTCHA_SERVER_KEY
 * в site.env на сервере (без пересборки статики). При сетевом сбое Yandex API — fail-open.
 */

const VALIDATE_URL = 'https://smartcaptcha.yandexcloud.net/validate';
const DEFAULT_TIMEOUT_MS = 3500;

export interface SmartCaptchaConfig {
  enabled: boolean;
  siteKey: string | null;
  serverKey: string | null;
}

export interface SmartCaptchaVerifyResult {
  ok: boolean;
  status: 'disabled' | 'ok' | 'missing' | 'failed' | 'error';
  message?: string;
}

export function getSmartCaptchaConfig(env: Record<string, string | undefined> = process.env): SmartCaptchaConfig {
  const siteKey = String(env.SMARTCAPTCHA_CLIENT_KEY || '').trim();
  const serverKey = String(env.SMARTCAPTCHA_SERVER_KEY || '').trim();
  const enabled = Boolean(siteKey && serverKey);
  return {
    enabled,
    siteKey: enabled ? siteKey : null,
    serverKey: enabled ? serverKey : null,
  };
}

export async function verifySmartCaptchaToken(
  token: string | undefined,
  ip: string | null | undefined,
  opts?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<SmartCaptchaVerifyResult> {
  const cfg = getSmartCaptchaConfig(opts?.env);
  if (!cfg.enabled || !cfg.serverKey) return { ok: true, status: 'disabled' };

  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken) return { ok: false, status: 'missing' };

  const fetchFn = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  (timer as unknown as { unref?: () => void }).unref?.();

  try {
    const params = new URLSearchParams();
    params.set('secret', cfg.serverKey);
    params.set('token', cleanToken);
    if (ip && ip !== 'unknown') params.set('ip', ip);

    const res = await fetchFn(VALIDATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: ctrl.signal,
    });

    if (!res.ok) return { ok: true, status: 'error', message: `http_${res.status}` };

    const data = (await res.json().catch(() => null)) as { status?: string; message?: string } | null;
    if (!data || typeof data !== 'object') return { ok: true, status: 'error', message: 'invalid_json' };
    if (data.status === 'ok') return { ok: true, status: 'ok' };
    return { ok: false, status: 'failed', message: typeof data.message === 'string' ? data.message : undefined };
  } catch (e) {
    return { ok: true, status: 'error', message: e instanceof Error ? e.message : 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}
