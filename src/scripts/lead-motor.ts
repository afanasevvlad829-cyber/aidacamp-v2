/**
 * lead-motor.ts — клиентская сводка «моторики» для антиспама АйДаКемп (единый стандарт с codims.ru).
 *
 * Состояние хранится на window.__acLeadMotor, чтобы работать одинаково между
 * Base.astro (ленивый старт при первом действии) и динамически загружаемыми формами.
 */
import type { LeadMotorics } from '../lib/leadSpam';

export type { LeadMotorics };

interface MotorState {
  inited: boolean;
  phoneEl: HTMLInputElement | null;
  phoneFocusTs: number;
  phoneFillMs: number | null;
  phoneInputEvents: number;
  phonePasted: boolean;
  clicksTotal: number;
  clicksCenter: number;
  pointerMoves: number;
  isTouch: boolean;
  docH: number;
  ts10: number | null;
  scrollToBottomMs: number | null;
}

declare global {
  interface Window {
    __acLeadMotor?: MotorState;
  }
}

const PHONE_SEL = 'input[type="tel"], input[name="phone"]';
const INTERACTIVE_SEL = 'button, a, input, select';
const MIN_TARGET_PX = 20;
const POINTER_MOVE_CAP = 50;
const MIN_LONG_DOC_PX = 3000;

function getState(): MotorState | null {
  if (typeof window === 'undefined') return null;
  if (!window.__acLeadMotor) {
    window.__acLeadMotor = {
      inited: false,
      phoneEl: null,
      phoneFocusTs: 0,
      phoneFillMs: null,
      phoneInputEvents: 0,
      phonePasted: false,
      clicksTotal: 0,
      clicksCenter: 0,
      pointerMoves: 0,
      isTouch: false,
      docH: 0,
      ts10: null,
      scrollToBottomMs: null,
    };
  }
  return window.__acLeadMotor;
}

function phoneDigits(el: HTMLInputElement): number {
  return (el.value.match(/\d/g) || []).length;
}

function isPhoneField(t: EventTarget | null): t is HTMLInputElement {
  return t instanceof HTMLInputElement && !!t.matches && t.matches(PHONE_SEL);
}

export function initLeadMotorics(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const st = getState();
  if (!st || st.inited) return;
  st.inited = true;

  const startPhoneMeasure = (el: HTMLInputElement) => {
    st.phoneEl = el;
    st.phoneFocusTs = Date.now();
    st.phoneFillMs = null;
    st.phoneInputEvents = 0;
    st.phonePasted = false;
  };

  const onFocusIn = (e: Event) => {
    if (!isPhoneField(e.target)) return;
    if (e.target !== st.phoneEl || (st.phoneFillMs == null && phoneDigits(e.target) <= 1)) {
      startPhoneMeasure(e.target);
    } else if (st.phoneFillMs == null) {
      st.phoneFocusTs = Date.now();
    }
  };

  const onFocusOut = (e: Event) => {
    if (!st.phoneEl || e.target !== st.phoneEl) return;
    if (st.phoneFillMs == null && phoneDigits(st.phoneEl) >= 10) {
      st.phoneFillMs = Date.now() - st.phoneFocusTs;
    }
  };

  const onInput = (e: Event) => {
    if (!st.phoneEl || e.target !== st.phoneEl) return;
    st.phoneInputEvents += 1;
    const inputType = (e as InputEvent).inputType;
    if (inputType === 'insertFromPaste' || inputType === 'insertReplacementText') {
      st.phonePasted = true;
    }
    if (phoneDigits(st.phoneEl) <= 1) {
      st.phoneFocusTs = Date.now();
      st.phoneFillMs = null;
      st.phoneInputEvents = 0;
      st.phonePasted = false;
    }
  };

  const onPaste = (e: Event) => {
    if (isPhoneField(e.target)) st.phonePasted = true;
  };

  const onClick = (e: Event) => {
    const ev = e as MouseEvent;
    if (ev.isTrusted === false) return;
    const el = (e.target as Element | null)?.closest?.(INTERACTIVE_SEL);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < MIN_TARGET_PX || rect.height < MIN_TARGET_PX) return;
    st.clicksTotal += 1;
    const rx = (ev.clientX - rect.left) / rect.width;
    const ry = (ev.clientY - rect.top) / rect.height;
    if (Math.abs(rx - 0.5) <= 0.02 && Math.abs(ry - 0.5) <= 0.06) st.clicksCenter += 1;
  };

  const onPointerMove = (e: Event) => {
    const ev = e as PointerEvent;
    if (ev.pointerType === 'touch') {
      st.isTouch = true;
      return;
    }
    if (ev.pointerType === 'mouse' && st.pointerMoves < POINTER_MOVE_CAP) st.pointerMoves += 1;
  };

  const onPointerDown = (e: Event) => {
    if ((e as PointerEvent).pointerType === 'touch') st.isTouch = true;
  };

  const scrollDepth = (): number => {
    const range = st.docH - window.innerHeight;
    return range > 0 ? window.scrollY / range : 0;
  };

  const measureDoc = () => {
    try {
      st.docH = Math.max(
        document.documentElement?.scrollHeight || 0,
        document.body?.scrollHeight || 0,
      );
      if (st.docH >= MIN_LONG_DOC_PX && st.ts10 == null && scrollDepth() <= 0.1) {
        st.ts10 = Date.now();
      }
    } catch { /* ignore */ }
  };

  const onScroll = () => {
    if (st.docH < MIN_LONG_DOC_PX) return;
    const depth = scrollDepth();
    const now = Date.now();
    if (depth <= 0.1) {
      st.ts10 = now;
      return;
    }
    if (st.ts10 != null && depth >= 0.9) {
      const dt = now - st.ts10;
      if (st.scrollToBottomMs == null || dt < st.scrollToBottomMs) {
        st.scrollToBottomMs = dt;
      }
      st.ts10 = null;
    }
  };

  try {
    st.isTouch = 'ontouchstart' in window && (navigator.maxTouchPoints || 0) > 0;
    const doc = document;
    doc.addEventListener('focusin', onFocusIn, { passive: true });
    doc.addEventListener('focusout', onFocusOut, { passive: true });
    doc.addEventListener('input', onInput, { passive: true });
    doc.addEventListener('paste', onPaste, { passive: true });
    doc.addEventListener('click', onClick, { passive: true });
    doc.addEventListener('pointermove', onPointerMove, { passive: true });
    doc.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
    }).requestIdleCallback;
    const idle = (fn: () => void) => {
      try {
        if (ric) ric(fn, { timeout: 2500 });
        else setTimeout(fn, 1500);
      } catch { /* ignore */ }
    };
    if (document.readyState === 'complete') idle(measureDoc);
    else window.addEventListener('load', () => idle(measureDoc), { once: true, passive: true });
    window.addEventListener('resize', () => idle(measureDoc), { passive: true });
  } catch { /* SSR/тесты */ }
}

export function getLeadMotorics(): LeadMotorics {
  const st = getState();
  if (!st) {
    return {
      phone_fill_ms: null,
      phone_input_events: 0,
      phone_pasted: false,
      clicks_total: 0,
      clicks_center: 0,
      pointer_moves: 0,
      is_touch: false,
      scroll_to_bottom_ms: null,
    };
  }
  try {
    if (st.phoneFillMs == null && st.phoneEl && phoneDigits(st.phoneEl) >= 10) {
      st.phoneFillMs = Date.now() - st.phoneFocusTs;
    }
  } catch { /* ignore */ }
  return {
    phone_fill_ms: st.phoneFillMs,
    phone_input_events: st.phoneInputEvents,
    phone_pasted: st.phonePasted,
    clicks_total: st.clicksTotal,
    clicks_center: st.clicksCenter,
    pointer_moves: st.pointerMoves,
    is_touch: st.isTouch,
    scroll_to_bottom_ms: st.scrollToBottomMs,
  };
}
