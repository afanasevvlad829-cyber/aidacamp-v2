/**
 * lead-guard.ts — клиентский слой защиты форм /api/lead на АйДаКемп:
 *  - пассивная моторика (lead-motor.ts)
 *  - ленивый одноразовый токен формы с GET /api/lead
 *  - ленивая невидимая Yandex SmartCaptcha (грузится ТОЛЬКО если сервер вернул captchaSiteKey)
 *  - сбор honeypot-поля `input[name="website"]`
 */

import { getLeadMotorics, initLeadMotorics, type LeadMotorics } from './lead-motor';

interface LeadInitPayload {
  token: string | null;
  captchaSiteKey: string | null;
}

interface SmartCaptchaApi {
  render: (
    container: HTMLElement | string,
    params: {
      sitekey: string;
      invisible?: boolean;
      hideShield?: boolean;
      callback?: (token: string) => void;
    },
  ) => number;
  execute: (widgetId?: number) => void;
  subscribe?: (widgetId: number, event: string, cb: () => void) => () => void;
}

interface GuardRuntime {
  scheduled: boolean;
  initPromise: Promise<LeadInitPayload> | null;
  cachedSiteKey: string | null;
  scriptPromise: Promise<SmartCaptchaApi | null> | null;
}

declare global {
  interface Window {
    smartCaptcha?: SmartCaptchaApi;
    __acSmartCaptchaOnload?: () => void;
    __acLeadGuard?: GuardRuntime;
  }
}

const SCRIPT_URL =
  'https://smartcaptcha.yandexcloud.net/captcha.js?render=onload&onload=__acSmartCaptchaOnload';

function rt(): GuardRuntime {
  if (typeof window === 'undefined') {
    return { scheduled: false, initPromise: null, cachedSiteKey: null, scriptPromise: null };
  }
  if (!window.__acLeadGuard) {
    window.__acLeadGuard = { scheduled: false, initPromise: null, cachedSiteKey: null, scriptPromise: null };
  }
  return window.__acLeadGuard;
}

function fetchLeadInit(): Promise<LeadInitPayload> {
  const g = rt();
  if (!g.initPromise) {
    g.initPromise = (async () => {
      try {
        const res = await fetch('/api/lead', { headers: { Accept: 'application/json' } });
        if (!res.ok) return { token: null, captchaSiteKey: g.cachedSiteKey };
        const json = (await res.json()) as { token?: unknown; captchaSiteKey?: unknown };
        const token = typeof json.token === 'string' && json.token ? json.token : null;
        const siteKey = typeof json.captchaSiteKey === 'string' && json.captchaSiteKey
          ? json.captchaSiteKey
          : null;
        if (siteKey) g.cachedSiteKey = siteKey;
        return { token, captchaSiteKey: siteKey };
      } catch {
        return { token: null, captchaSiteKey: g.cachedSiteKey };
      }
    })();
  }
  return g.initPromise;
}

function preloadSmartCaptcha(timeoutMs = 5000): Promise<SmartCaptchaApi | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.smartCaptcha) return Promise.resolve(window.smartCaptcha);
  const g = rt();
  if (g.scriptPromise) return g.scriptPromise;

  g.scriptPromise = new Promise<SmartCaptchaApi | null>((resolve) => {
    let settled = false;
    const done = (api: SmartCaptchaApi | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(api);
    };
    const timer = setTimeout(() => done(window.smartCaptcha ?? null), timeoutMs);
    window.__acSmartCaptchaOnload = () => done(window.smartCaptcha ?? null);

    const existing = document.querySelector<HTMLScriptElement>('script[data-ac-smartcaptcha]');
    if (existing) {
      if (window.smartCaptcha) done(window.smartCaptcha);
      return;
    }

    const s = document.createElement('script');
    s.src = SCRIPT_URL;
    s.async = true;
    s.defer = true;
    s.dataset.acSmartcaptcha = '1';
    s.onerror = () => {
      g.scriptPromise = null;
      done(null);
    };
    document.head.appendChild(s);
  });

  return g.scriptPromise;
}

async function executeSmartCaptcha(siteKey: string, timeoutMs = 45000): Promise<string | null> {
  const api = await preloadSmartCaptcha();
  if (!api) return null;

  return new Promise<string | null>((resolve, reject) => {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;';
    document.body.appendChild(host);

    let finished = false;
    const unsubs: Array<() => void> = [];
    const cleanup = () => {
      clearTimeout(timer);
      for (const u of unsubs) { try { u(); } catch {} }
      setTimeout(() => { try { host.remove(); } catch {} }, 300);
    };
    const finishOk = (token: string) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(token);
    };
    const finishErr = (err: Error) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(err);
    };

    const timer = setTimeout(() => finishErr(new Error('captcha_timeout')), timeoutMs);

    try {
      const widgetId = api.render(host, {
        sitekey: siteKey,
        invisible: true,
        hideShield: true,
        callback: (token: string) => {
          if (token) finishOk(token);
          else finishErr(new Error('captcha_empty'));
        },
      });
      if (typeof api.subscribe === 'function') {
        unsubs.push(
          api.subscribe(widgetId, 'challenge-hidden', () => {
            setTimeout(() => { if (!finished) finishErr(new Error('captcha_cancelled')); }, 200);
          }),
        );
        unsubs.push(api.subscribe(widgetId, 'network-error', () => finishOk('')));
        unsubs.push(api.subscribe(widgetId, 'javascript-error', () => finishOk('')));
      }
      api.execute(widgetId);
    } catch {
      finishOk('');
    }
  });
}

function getHoneypotValue(): string {
  try {
    for (const el of Array.from(document.querySelectorAll<HTMLInputElement>('input[name="website"]'))) {
      if (el.value && el.value.trim()) return el.value.trim();
    }
  } catch { /* ignore */ }
  return '';
}

export function initLeadGuard(): void {
  initLeadMotorics();
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const g = rt();
  if (g.scheduled) return;
  g.scheduled = true;

  try {
    let kicked = false;
    const kick = () => {
      if (kicked) return;
      kicked = true;
      void fetchLeadInit();
    };
    const onFormFocus = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('form')) {
        kick();
        void fetchLeadInit().then((cfg) => {
          if (cfg.captchaSiteKey) void preloadSmartCaptcha();
        });
      }
    };
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void;
    }).requestIdleCallback;
    if (ric) ric(kick, { timeout: 2000 });
    else setTimeout(kick, 1000);
    document.addEventListener('focusin', onFormFocus, { passive: true });
  } catch { /* ignore */ }
}

export interface LeadGuardFields {
  hp?: string;
  motor: LeadMotorics;
  lead_token?: string;
  smart_token?: string;
}

export async function collectLeadGuard(): Promise<LeadGuardFields> {
  initLeadGuard();
  const g = rt();
  const cfg = await Promise.race<LeadInitPayload>([
    fetchLeadInit(),
    new Promise<LeadInitPayload>((resolve) =>
      setTimeout(() => resolve({ token: null, captchaSiteKey: g.cachedSiteKey }), 1500),
    ),
  ]);
  g.initPromise = null;

  let smartToken: string | null = null;
  if (cfg.captchaSiteKey) {
    smartToken = await executeSmartCaptcha(cfg.captchaSiteKey);
  }

  const hp = getHoneypotValue();
  return {
    ...(hp ? { hp } : {}),
    motor: getLeadMotorics(),
    ...(cfg.token ? { lead_token: cfg.token } : {}),
    ...(smartToken ? { smart_token: smartToken } : {}),
  };
}
