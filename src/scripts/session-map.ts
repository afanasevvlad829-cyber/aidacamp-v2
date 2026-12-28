/**
 * session-map.ts — путь посетителя: клики, видимость разделов, время, шаги формы и поведенческий сегмент.
 * Значения полей, телефоны и имена НЕ собираются: только факт заполнения и длина. Отправка — на /api/sm (прокси сайта).
 * Версия страницы (pver) = хэш структуры DOM без текста: меняется вёрстка — меняется версия; цена в тексте — нет.
 * Локальные/LAN-хосты не шлют данные; для проверки на стенде: ?sm_test=1 (события помечаются test).
 */
import {
  computeLiveSegment,
  isInfoPath,
  isPriceSignal,
  isTrustSignal,
  isTrackedFormField,
  markedSection,
  trackedAction,
  trackSectionViews,
  type LiveSignals,
  type VisitorSegment,
} from "./session-map-behavior";

const ENDPOINT = "/api/sm";
const METRIKA_COUNTER = 96499295;
const SITE_TAG = "aidacamp";
const MAX_EVENTS = 300;
const FLUSH_MS = 3000;
const VISIBLE_SAMPLE_MS = 30000;
const FORM_ABANDON_MS = 18000;

const BOT =
  /bot|spider|crawl|slurp|fetcher|yadirect|yandexmetrika|yandexdirect|lighthouse|headless|pagespeed|preview|facebookexternalhit|mediapartners/i;

function rnd(): string {
  const a = new Uint8Array(8);
  (crypto as Crypto).getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

function store(
  kind: "local" | "session",
  key: string,
  val?: string,
): string | null {
  try {
    const s = kind === "local" ? localStorage : sessionStorage;
    if (val !== undefined) s.setItem(key, val);
    return s.getItem(key);
  } catch {
    return null;
  }
}

function isPrivateHost(h: string): boolean {
  h = h.toLowerCase().replace(/\.$/, "");
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h === "[::1]" ||
    h === "0.0.0.0" ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    location.protocol === "file:"
  );
}

function deviceClass(): "mobile" | "tablet" | "desktop" {
  const w = window.innerWidth;
  return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
}

function structHash(): string {
  const parts: string[] = [];
  const skip = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "SVG",
    "PATH",
    "LINK",
    "META",
    "TEMPLATE",
  ]);
  const walk = (el: Element, depth: number) => {
    if (depth > 14 || skip.has(el.tagName.toUpperCase()) || el.id === "ag-root")
      return;
    const cls = (el.getAttribute("class") || "")
      .split(/\s+/)
      .filter(
        (c) =>
          c &&
          !/^(is-|has-|js-|active|open|show|hidden|visible|astro-)/.test(c),
      )
      .sort()
      .join(".");
    parts.push(
      `${depth}${el.tagName.toLowerCase()}${el.id && !/\d{4,}/.test(el.id) ? "#" + el.id : ""}${cls ? "." + cls : ""}`,
    );
    for (const k of Array.from(el.children)) walk(k, depth + 1);
  };
  if (document.body) walk(document.body, 0);
  let h = 2166136261;
  const s = parts.join("|");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16) + "-" + parts.length.toString(16);
}

function selectorOf(el: Element): string {
  const out: string[] = [];
  let cur: Element | null = el;
  for (
    let i = 0;
    cur && cur !== document.body && i < 4;
    i++, cur = cur.parentElement
  ) {
    const t = cur.getAttribute("data-t");
    if (t) {
      out.unshift(`[data-t="${t}"]`);
      break;
    }
    if (cur.id && !/\d{4,}/.test(cur.id)) {
      out.unshift("#" + cur.id);
      break;
    }
    const cls = (cur.getAttribute("class") || "")
      .split(/\s+/)
      .filter((c) => c && !/^(is-|has-|js-|active|open|show|astro-)/.test(c))
      .slice(0, 2)
      .join(".");
    out.unshift(cur.tagName.toLowerCase() + (cls ? "." + cls : ""));
  }
  return out.join(">").slice(0, 160);
}

function labelOf(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return "";
  const raw = (
    (el as HTMLElement).innerText ||
    el.getAttribute("aria-label") ||
    ""
  )
    .trim()
    .replace(/\s+/g, " ");
  return raw.replace(/\d{4,}/g, "#").slice(0, 40);
}

function loadSignals(): LiveSignals {
  const fallback: LiveSignals = {
    pvs: 0,
    priceTouches: 0,
    trustSections: [],
    allSections: [],
    rageCount: 0,
    deadClicks: 0,
    fieldFocused: false,
    formAbandoned: false,
    submitted: false,
    leadSent: false,
    contactClicked: false,
    fastAction: false,
    copyPrice: false,
    infoOnly: true,
    visSec: 0,
    maxScroll: 0,
  };
  try {
    const raw = store("session", "sm_sig");
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function start(): void {
  const test =
    /[?&]sm_test=1/.test(location.search) ||
    store("session", "sm_test") === "1";
  if (test) store("session", "sm_test", "1");
  const ua = navigator.userAgent || "";
  if (
    BOT.test(ua) ||
    (navigator as unknown as { webdriver?: boolean }).webdriver === true
  )
    return;
  if (isPrivateHost(location.hostname) && !test) return;
  if (
    (window as unknown as Record<string, unknown>)[
      `ym_disable${METRIKA_COUNTER}`
    ] &&
    !test
  )
    return;

  const vid =
    store("local", "sm_vid") || store("local", "sm_vid", rnd()) || rnd();
  const now = Date.now();
  let sid = store("session", "sm_sid");
  const last = Number(store("session", "sm_last") || 0);
  if (!sid || now - last > 30 * 60 * 1000) {
    sid = store("session", "sm_sid", rnd()) || rnd();
    store("session", "sm_sig", "");
  }
  const touch = () => store("session", "sm_last", String(Date.now()));
  touch();

  const startedAt = Number(store("session", "sm_started") || 0) || now;
  store("session", "sm_started", String(startedAt));

  const sig = loadSignals();
  sig.pvs += 1;
  if (!isInfoPath(location.pathname)) sig.infoOnly = false;
  if (isPriceSignal(location.pathname)) sig.priceTouches += 1;
  if (/^\/(?:thank-you|fortune-success)(?:\/|$)/.test(location.pathname))
    sig.leadSent = true;

  let currentSegment: VisitorSegment | "" =
    (store("session", "sm_seg") as VisitorSegment) || "";
  let segmentEmits = 0;
  let priceHesitationSent = false;
  let abandonTimer: number | null = null;
  let lastBlurredField = "";
  let fieldFocusedThisPage = false;

  let metrikaClientId = "";
  const queue: Record<string, unknown>[] = [];
  let sent = 0;
  let pver = "";
  const viewId = rnd();
  const page = () => location.pathname.slice(0, 300);
  const armOf = (): string => {
    const w = (window as unknown as { __agArm?: unknown }).__agArm;
    if (typeof w === "string" && w) return w;
    const m = document.cookie.match(/(?:^|; )codims_ab=([a-z]+)/);
    return m ? m[1] : "";
  };

  function push(e: Record<string, unknown>, touchSession = true): void {
    if (sent + queue.length >= MAX_EVENTS) return;
    queue.push({
      ts: Date.now(),
      page: page(),
      pver,
      dev: deviceClass(),
      view_id: viewId,
      ...e,
    });
    if (touchSession) touch();
  }

  function saveSignals(): void {
    store("session", "sm_sig", JSON.stringify(sig));
  }

  function syncSegment(emitEvent = true): void {
    saveSignals();
    const next = computeLiveSegment(sig);
    document.documentElement.dataset.smSegment = next;
    (window as unknown as { __smSegment?: string }).__smSegment = next;
    if (next !== currentSegment) {
      currentSegment = next;
      store("session", "sm_seg", next);
      window.dispatchEvent(
        new CustomEvent("sm:segment", { detail: { segment: next } }),
      );
      if (emitEvent && segmentEmits < 5) {
        segmentEmits += 1;
        push({ t: "segment", seg: next }, false);
      }
    }
    if (
      !priceHesitationSent &&
      next === "price_comparing" &&
      !sig.submitted &&
      !sig.leadSent &&
      (sig.priceTouches >= 2 || sig.visSec >= 25)
    ) {
      priceHesitationSent = true;
      push({ t: "price_hesitation", touches: sig.priceTouches }, false);
    }
  }

  function flush(beacon = false): void {
    if (!queue.length) return;
    const events = queue.splice(0, 100);
    const body = JSON.stringify({
      v: 1,
      vid,
      sid,
      arm: armOf(),
      test: test ? 1 : 0,
      metrika_counter: METRIKA_COUNTER,
      metrika_client_id: metrikaClientId,
      events,
    });
    sent += events.length;
    try {
      if (
        beacon &&
        navigator.sendBeacon?.(
          ENDPOINT,
          new Blob([body], { type: "application/json" }),
        )
      )
        return;
      fetch(ENDPOINT, {
        method: "POST",
        body,
        keepalive: true,
        headers: { "Content-Type": "application/json" },
      }).catch(() => {});
    } catch {
      /* аналитика не мешает работе сайта */
    }
  }

  function requestMetrikaClientId(attempt = 0): void {
    if (
      (window as unknown as Record<string, unknown>)[
        `ym_disable${METRIKA_COUNTER}`
      ]
    )
      return;
    const ym = (window as unknown as { ym?: (...args: unknown[]) => void }).ym;
    if (typeof ym !== "function") {
      if (attempt < 10)
        setTimeout(() => requestMetrikaClientId(attempt + 1), 500);
      return;
    }
    try {
      ym(METRIKA_COUNTER, "getClientID", (value: unknown) => {
        const id = String(value ?? "");
        if (!/^\d{1,30}$/.test(id) || metrikaClientId) return;
        metrikaClientId = id;
        push({ t: "identity" });
      });
    } catch {
      /* Метрика недоступна */
    }
  }
  requestMetrikaClientId();

  let pvSent = false;
  const sendPv = () => {
    if (pvSent) return;
    pvSent = true;
    pver = structHash();
    const sectionsTracked = trackSectionViews((view) => {
      push({ t: "section_view", ...view }, false);
      if (!sig.allSections.includes(view.section))
        sig.allSections.push(view.section);
      if (isPriceSignal(view.section) || isPriceSignal(view.label))
        sig.priceTouches += 1;
      if (
        (isTrustSignal(view.section) || isTrustSignal(view.label)) &&
        !sig.trustSections.includes(view.section)
      ) {
        sig.trustSections.push(view.section);
      }
      syncSegment(true);
    });
    const q = new URLSearchParams(location.search);
    const pvPayload: Record<string, unknown> = {
      t: "pv",
      sections_tracked: sectionsTracked,
      vw: window.innerWidth,
      vh: window.innerHeight,
      dpr: Math.round((window.devicePixelRatio || 1) * 10) / 10,
      doc_h: document.documentElement.scrollHeight,
      ref: (document.referrer || "").replace(/[?#].*$/, "").slice(0, 200),
      utm: ["utm_source", "utm_medium", "utm_campaign"]
        .map((k) => q.get(k) || "")
        .join("|")
        .replace(/^\|+$/, ""),
    };
    if (SITE_TAG) pvPayload.site = SITE_TAG;
    push(pvPayload);
    syncSegment(false);
  };

  const scheduleSendPv = () => {
    const ric = (
      window as unknown as {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout: number },
        ) => void;
      }
    ).requestIdleCallback;
    if (ric) ric(sendPv, { timeout: 2500 });
    else setTimeout(sendPv, 800);
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", scheduleSendPv, {
      once: true,
    });
  else scheduleSendPv();

  let recent: { x: number; y: number; t: number }[] = [];
  document.addEventListener(
    "click",
    (ev) => {
      const tgt = ev.target as Element | null;
      if (!tgt || !(tgt as Element).closest) return;
      const el =
        tgt.closest(
          'a,button,input,select,textarea,label,summary,[role="button"],[data-t],[data-sm-action]',
        ) || tgt;
      const r = el.getBoundingClientRect();
      const interactive =
        el !== tgt ||
        el.matches(
          'a,button,input,select,textarea,label,summary,[role="button"],[data-t],[data-sm-action]',
        );
      const act = trackedAction(el);
      const sec = markedSection(el);
      const txt = labelOf(el);
      const sel = selectorOf(el);
      const href =
        el.tagName === "A"
          ? ((el as HTMLAnchorElement).getAttribute("href") || "")
              .replace(/[?#].*$/, "")
              .slice(0, 120)
          : undefined;
      const d = {
        t: "click",
        sel,
        tag: el.tagName.toLowerCase(),
        txt,
        action: act,
        section: sec,
        rx: r.width
          ? Math.round(((ev.clientX - r.left) / r.width) * 100) / 100
          : 0,
        ry: r.height
          ? Math.round(((ev.clientY - r.top) / r.height) * 100) / 100
          : 0,
        x: Math.round(ev.pageX),
        y: Math.round(ev.pageY),
        vw: window.innerWidth,
        doc_h: document.documentElement.scrollHeight,
        href,
        dead: interactive ? undefined : 1,
      };
      const tnow = Date.now();
      recent = recent.filter(
        (c) =>
          tnow - c.t < 700 && Math.hypot(c.x - ev.pageX, c.y - ev.pageY) < 40,
      );
      recent.push({ x: ev.pageX, y: ev.pageY, t: tnow });
      push(d);

      if (!interactive) sig.deadClicks += 1;
      if (
        isPriceSignal(sel) ||
        isPriceSignal(txt) ||
        isPriceSignal(href) ||
        act === "pricing"
      ) {
        sig.priceTouches += 1;
      }
      if (
        act &&
        [
          "phone",
          "telegram",
          "whatsapp",
          "max",
          "booking",
          "booking_open",
          "email",
        ].includes(act)
      ) {
        sig.contactClicked = true;
        if (Date.now() - startedAt <= 45000) sig.fastAction = true;
      }
      if (recent.length >= 3) {
        push({ t: "rage", sel: d.sel, x: d.x, y: d.y });
        sig.rageCount += 1;
        recent = [];
      }
      syncSegment(true);
      if (el.tagName === "A") flush(true);
    },
    true,
  );

  let maxDepth = 0;
  const onScroll = () => {
    const h = document.documentElement.scrollHeight - window.innerHeight;
    if (h <= 0) return;
    const p = Math.min(100, Math.round(((window.scrollY / h) * 100) / 10) * 10);
    if (p > maxDepth) {
      maxDepth = p;
      sig.maxScroll = Math.max(sig.maxScroll, p);
      push({ t: "scroll", d: p });
    }
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  const fieldKey = (f: Element) =>
    (
      (f.getAttribute("name") ||
        f.getAttribute("id") ||
        f.getAttribute("type") ||
        f.tagName) as string
    ).slice(0, 30);

  document.addEventListener("focusin", (e) => {
    const f = e.target as HTMLInputElement | null;
    if (f && isTrackedFormField(f)) {
      fieldFocusedThisPage = true;
      if (abandonTimer !== null) {
        window.clearTimeout(abandonTimer);
        abandonTimer = null;
      }
      sig.fieldFocused = true;
      if (Date.now() - startedAt <= 45000) sig.fastAction = true;
      push({ t: "field", a: "focus", f: fieldKey(f) });
      syncSegment(true);
    }
  });

  document.addEventListener("focusout", (e) => {
    const f = e.target as HTMLInputElement | null;
    if (f && isTrackedFormField(f)) {
      const fk = fieldKey(f);
      lastBlurredField = fk;
      push({
        t: "field",
        a: "blur",
        f: fk,
        len: (f.value || "").length,
        ok: f.checkValidity ? (f.checkValidity() ? 1 : 0) : undefined,
      });
      if (!sig.submitted && !sig.leadSent && !sig.formAbandoned) {
        if (abandonTimer !== null) window.clearTimeout(abandonTimer);
        abandonTimer = window.setTimeout(() => {
          if (!sig.submitted && !sig.leadSent && !sig.formAbandoned) {
            sig.formAbandoned = true;
            push({ t: "form_abandon", f: lastBlurredField });
            syncSegment(true);
          }
        }, FORM_ABANDON_MS);
      }
    }
  });

  document.addEventListener(
    "submit",
    (e) => {
      if (abandonTimer !== null) {
        window.clearTimeout(abandonTimer);
        abandonTimer = null;
      }
      sig.submitted = true;
      sig.formAbandoned = false;
      push({ t: "submit", f: fieldKey(e.target as Element) });
      syncSegment(true);
    },
    true,
  );

  document.addEventListener("copy", (e) => {
    const tgt = e.target instanceof Element ? e.target : document.activeElement;
    if (!tgt) return;
    const sec = markedSection(tgt) || "";
    const sel = selectorOf(tgt);
    if (
      isPriceSignal(sec) ||
      isPriceSignal(sel) ||
      isPriceSignal(location.pathname)
    ) {
      sig.copyPrice = true;
      sig.priceTouches += 2;
      push({ t: "copy", ctx: sec || "price", sel });
      syncSegment(true);
    }
  });

  window.addEventListener("sm:step", (e) =>
    push({
      t: "step",
      s: String((e as CustomEvent).detail || "").slice(0, 30),
    }),
  );
  window.addEventListener("sm:lead", () => {
    sig.leadSent = true;
    sig.formAbandoned = false;
    push({ t: "lead" });
    syncSegment(true);
    flush();
  });
  window.addEventListener("error", (e) =>
    push({
      t: "err",
      m: String(e.message || "").slice(0, 120),
      src: String(e.filename || "")
        .replace(/[?#].*$/, "")
        .slice(-60),
      ln: e.lineno,
    }),
  );

  let visMs = 0;
  let visSince =
    document.visibilityState === "visible" ? performance.now() : null;
  let lastVisibleSample: number | null = null;
  function saveVisibleTime(type: "dwell" | "leave", stop = false): void {
    if (visSince === null) return;
    const elapsed = Math.round(visMs + performance.now() - visSince);
    if (stop) {
      visMs = elapsed;
      visSince = null;
    }
    if (elapsed === lastVisibleSample) return;
    sig.visSec = Math.max(sig.visSec, Math.round(elapsed / 1000));
    sendPv();
    push(
      {
        t: type,
        vis_ms: elapsed,
        vis_s: Math.round(elapsed / 1000),
        depth: maxDepth,
      },
      false,
    );
    syncSegment(type === "dwell");
    lastVisibleSample = elapsed;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (
        fieldFocusedThisPage &&
        !sig.submitted &&
        !sig.leadSent &&
        !sig.formAbandoned
      ) {
        sig.formAbandoned = true;
        push({ t: "form_abandon", f: lastBlurredField || "form" }, false);
      }
      saveVisibleTime("leave", true);
      flush(true);
    } else if (visSince === null) {
      visSince = performance.now();
    }
  });
  window.addEventListener("pagehide", () => {
    saveVisibleTime("leave", true);
    flush(true);
  });
  window.addEventListener("pageshow", () => {
    if (visSince === null && document.visibilityState === "visible")
      visSince = performance.now();
  });
  setInterval(() => saveVisibleTime("dwell"), VISIBLE_SAMPLE_MS);
  setInterval(() => flush(false), FLUSH_MS);
}

try {
  start();
} catch {
  /* аналитика не ломает страницу */
}
