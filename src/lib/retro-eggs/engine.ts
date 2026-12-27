import { SPR } from './sprites';
import type { EggName, EngineUI } from './types';

export type { EggName, EngineUI };

let ui: EngineUI | null = null;
let autoMode = false;
let runId = 0;
let audioCtx: AudioContext | null = null;
let finaleTimer: number | null = null;
const timers = new Set<number>();
const intervals = new Set<number>();
const cleanups: Array<() => void> = [];

const isDesktop = () => window.innerWidth >= (ui?.desktopMinWidth ?? 640);

const setT = (fn: () => void, ms: number, id: number) => {
  const t = window.setTimeout(() => {
    timers.delete(t);
    if (id === runId) fn();
  }, ms);
  timers.add(t);
  return t;
};

const setI = (fn: () => void, ms: number, id: number) => {
  const t = window.setInterval(() => {
    if (id !== runId) {
      clearInterval(t);
      intervals.delete(t);
      return;
    }
    fn();
  }, ms);
  intervals.add(t);
  return t;
};

const wait = (ms: number, id: number) =>
  new Promise<void>((res, rej) => {
    const t = window.setTimeout(() => {
      timers.delete(t);
      if (id === runId) res();
      else rej('cancel');
    }, ms);
    timers.add(t);
  });

export function initEngine(nextUi: EngineUI): void {
  ui = nextUi;
}

export function hideFinale(): void {
  if (finaleTimer !== null) {
    clearTimeout(finaleTimer);
    finaleTimer = null;
  }
  ui?.finaleEl?.classList.remove('is-open');
}

export function showFinale(): void {
  if (!ui?.finaleEl) return;
  hideFinale();
  ui.finaleEl.classList.add('is-open');
  finaleTimer = window.setTimeout(hideFinale, 10000);
}

export function resetAll(): void {
  runId++;
  timers.forEach((t) => clearTimeout(t));
  timers.clear();
  intervals.forEach((t) => clearInterval(t));
  intervals.clear();
  while (cleanups.length) {
    try {
      cleanups.pop()?.();
    } catch {
      /* ignore cleanup error */
    }
  }
  if (ui) {
    ui.fx.innerHTML = '';
    if (ui.statusEl) ui.statusEl.textContent = '';
  }
}

function setStatus(text: string): void {
  if (ui?.statusEl) ui.statusEl.textContent = text;
}

function tone(f0: number, f1: number, durMs: number, type: OscillatorType = 'square', gain = 0.05): void {
  if (!ui?.soundCb?.checked) return;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioCtx) audioCtx = new Ctor();
    const now = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + durMs / 1000);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + durMs / 1000);
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start(now);
    o.stop(now + durMs / 1000 + 0.01);
  } catch {
    /* ignore audio errors */
  }
}

function noise(durMs: number, gain = 0.05): void {
  if (!ui?.soundCb?.checked) return;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioCtx) audioCtx = new Ctor();
    const buf = audioCtx.createBuffer(1, Math.floor((audioCtx.sampleRate * durMs) / 1000), audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = audioCtx.createBufferSource();
    const g = audioCtx.createGain();
    src.buffer = buf;
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + durMs / 1000);
    src.connect(g);
    g.connect(audioCtx.destination);
    src.start();
  } catch {
    /* ignore audio errors */
  }
}

function spawn(html: string, x: number, y: number, w: number, h: number, cls = ''): HTMLDivElement {
  const d = document.createElement('div');
  d.className = `egg-sp ${cls}`;
  d.style.width = `${w}px`;
  d.style.height = `${h}px`;
  d.style.transform = `translate(${x}px, ${y}px)`;
  d.innerHTML = html;
  ui!.fx.appendChild(d);
  return d;
}

function rect(x: number, y: number, w: number, h: number, bg: string, extra = ''): HTMLDivElement {
  const d = document.createElement('div');
  d.className = 'egg-sp';
  d.style.cssText += `width:${w}px;height:${h}px;background:${bg};transform:translate(${x}px,${y}px);${extra}`;
  ui!.fx.appendChild(d);
  return d;
}

function isVis(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return r.width > 12 && r.height > 10 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0;
}

async function jumpTo(el: HTMLElement | null, id: number): Promise<void> {
  if (!el || autoMode) return;
  el.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'center' });
  await wait(90, id);
}

// 1. PAC-MAN (Arcade 1980): line-by-line boustrophedon eating.
//    - Measures exact visual lines via Range.getClientRects() (zero DOM mutation inside target).
//    - Renders independent fixed-position line clones so line 2 stays intact while line 1 is eaten.
//    - Discrete chomp bites synced with mouth phase (PM_WIDE -> PM_HALF -> PM_CLOSED -> PM_HALF) + ink crumbs.
//    - Turns 90deg down at end of line 1, reverses to eat line 2 left-to-right (no empty whitespace!).
//    - Tracks live scroll delta so clones and Pac-Man stay locked to the paragraph.
interface VisualLine {
  top: number;
  bottom: number;
  left: number;
  right: number;
  height: number;
  midY: number;
}

function measureVisualLines(el: HTMLElement): VisualLine[] {
  const raw: DOMRect[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  const range = document.createRange();
  while (node) {
    const text = node.textContent || '';
    if (text.trim().length > 0) {
      range.selectNodeContents(node);
      const rects = range.getClientRects();
      for (let i = 0; i < rects.length; i++) {
        const cr = rects[i];
        if (cr.width > 1 && cr.height > 2) raw.push(cr);
      }
    }
    node = walker.nextNode();
  }
  range.detach?.();

  if (!raw.length) {
    const r = el.getBoundingClientRect();
    return [{ top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, midY: r.top + r.height / 2 }];
  }

  raw.sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: VisualLine[] = [];
  for (const cr of raw) {
    const mid = cr.top + cr.height / 2;
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(mid - prev.midY) < Math.max(prev.height, cr.height) * 0.55) {
      prev.top = Math.min(prev.top, cr.top);
      prev.bottom = Math.max(prev.bottom, cr.bottom);
      prev.left = Math.min(prev.left, cr.left);
      prev.right = Math.max(prev.right, cr.right);
      prev.height = prev.bottom - prev.top;
      prev.midY = (prev.top + prev.bottom) / 2;
    } else {
      lines.push({
        top: cr.top,
        bottom: cr.bottom,
        left: cr.left,
        right: cr.right,
        height: cr.height,
        midY: mid,
      });
    }
  }
  return lines;
}

function buildLineClone(target: HTMLElement, baseRect: DOMRect, line: VisualLine, idx: number, totalLines: number, nextTop?: number, prevBottom?: number): HTMLDivElement {
  const cs = getComputedStyle(target);
  const holder = document.createElement('div');
  holder.className = 'egg-sp';
  holder.style.width = `${baseRect.width}px`;
  holder.style.height = `${baseRect.height}px`;
  holder.style.transform = `translate(${baseRect.left}px, ${baseRect.top}px)`;
  holder.style.overflow = 'visible';

  const clone = target.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  clone.style.margin = '0';
  clone.style.padding = `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`;
  clone.style.width = `${baseRect.width}px`;
  clone.style.height = `${baseRect.height}px`;
  clone.style.boxSizing = 'border-box';
  clone.style.font = cs.font;
  clone.style.letterSpacing = cs.letterSpacing;
  clone.style.wordSpacing = cs.wordSpacing;
  clone.style.lineHeight = cs.lineHeight;
  clone.style.textAlign = cs.textAlign;
  clone.style.color = cs.color;
  clone.style.visibility = 'visible';
  clone.style.pointerEvents = 'none';
  clone.style.transition = 'none';
  clone.style.clipPath = 'none';

  // Vertical band strictly isolating this line (generous top/bottom for underlines/descenders without touching neighbor lines)
  const topBound = idx === 0 ? baseRect.top - 4 : (prevBottom !== undefined ? (prevBottom + line.top) / 2 : line.top - 2);
  const botBound = idx === totalLines - 1 ? baseRect.bottom + 6 : (nextTop !== undefined ? (line.bottom + nextTop) / 2 : line.bottom + 2);
  const topInset = Math.max(0, topBound - baseRect.top);
  const botInset = Math.max(0, baseRect.bottom - botBound);
  clone.dataset.topInset = String(topInset);
  clone.dataset.botInset = String(botInset);
  clone.style.clipPath = `inset(${topInset}px 0px ${botInset}px 0px)`;

  holder.appendChild(clone);
  return holder;
}

function spawnCrumbs(x: number, y: number, color: string, dirX: number, id: number): void {
  for (let i = 0; i < 2; i++) {
    const sz = i === 0 ? 3 : 2;
    const cy = y + (Math.random() - 0.5) * 10;
    const c = rect(x, cy, sz, sz, color);
    const vx = dirX * (16 + Math.random() * 24);
    const vy = (Math.random() - 0.65) * 34;
    c.animate(
      [
        { transform: `translate(${x}px, ${cy}px)`, opacity: 0.95 },
        { transform: `translate(${x + vx}px, ${cy + vy + 10}px)`, opacity: 0 },
      ],
      { duration: 240, easing: 'ease-out', fill: 'forwards' },
    );
    setT(() => c.remove(), 260, id);
  }
}

async function pacmanEatElement(el: HTMLElement | null, dark: boolean, label: string): Promise<void> {
  if (!ui || !el) return;
  const target: HTMLElement = el;
  resetAll();
  const id = runId;
  await jumpTo(target, id);

  const baseRect = target.getBoundingClientRect();
  const lines = measureVisualLines(target);
  if (!lines.length) return;

  const cs = getComputedStyle(target);
  const inkColor = cs.color || (dark ? '#f8fafc' : '#334155');
  const avgLineH = lines.reduce((s, l) => s + l.height, 0) / lines.length;
  // Scale to ~1.65x line height (34–40px): bold unmistakable Pac-Man centered on ONE line at a time
  const pacSz = Math.round(Math.max(32, Math.min(40, avgLineH * 1.68)));
  const outline = dark ? '' : 'egg-ol-light';
  // Arcade chomp mouth edge: aligns where letters disappear right inside the V-jaw (never behind the cheek!)
  const mouthOffset = pacSz * 0.08;

  const prevVis = target.style.visibility;
  const prevOp = target.style.opacity;
  const prevTr = target.style.transition;
  const lineHolders: HTMLDivElement[] = [];
  const lineClones: HTMLElement[] = [];

  for (let i = 0; i < lines.length; i++) {
    const holder = buildLineClone(
      target,
      baseRect,
      lines[i],
      i,
      lines.length,
      lines[i + 1]?.top,
      lines[i - 1]?.bottom,
    );
    ui.fx.appendChild(holder);
    lineHolders.push(holder);
    lineClones.push(holder.firstElementChild as HTMLElement);
  }

  target.style.visibility = 'hidden';
  cleanups.push(() => {
    lineHolders.forEach((h) => h.remove());
    target.style.visibility = prevVis;
    target.style.opacity = prevOp;
    target.style.transition = prevTr;
  });

  const getDelta = () => {
    const cr = target.getBoundingClientRect();
    return { dx: cr.left - baseRect.left, dy: cr.top - baseRect.top };
  };

  const syncClones = (dx: number, dy: number) => {
    for (let i = 0; i < lineHolders.length; i++) {
      lineHolders[i].style.transform = `translate(${baseRect.left + dx}px, ${baseRect.top + dy}px)`;
    }
  };

  const clipLine = (idx: number, leftPx: number, rightPx: number) => {
    const clone = lineClones[idx];
    const ti = clone.dataset.topInset || '0';
    const bi = clone.dataset.botInset || '0';
    clone.style.clipPath = `inset(${ti}px ${Math.max(0, rightPx)}px ${bi}px ${Math.max(0, leftPx)}px)`;
  };

  setStatus(label);
  const pac = spawn(SPR.PM_WIDE, baseRect.right + pacSz, lines[0].midY - pacSz / 2, pacSz, pacSz, outline);
  pac.style.setProperty('width', `${pacSz}px`, 'important');
  pac.style.setProperty('height', `${pacSz}px`, 'important');
  pac.style.zIndex = '92';

  // Snappy 1980 arcade chomp cycle (mouth open ~80% of the time!)
  const chompFrames = ['PM_WIDE', 'PM_HALF', 'PM_CLOSED', 'PM_HALF'] as const;
  const chompDurs = [82, 56, 44, 56];
  let fi = 0;
  let lastChompTs = performance.now();
  let biteTick = false;

  const updateChomp = (now: number) => {
    if (now - lastChompTs >= chompDurs[fi]) {
      lastChompTs = now;
      fi = (fi + 1) % chompFrames.length;
      pac.innerHTML = SPR[chompFrames[fi]];
      if (chompFrames[fi] === 'PM_CLOSED') biteTick = true;
    }
  };

  let wk = true;
  const wkInt = setI(() => {
    wk = !wk;
    tone(wk ? 290 : 410, wk ? 360 : 300, 75, 'triangle', 0.03);
  }, 240, id);

  const totalTextW = lines.reduce((s, l) => s + (l.right - l.left), 0);
  // Keep total eating brisk & lively even on wrapped 3-4 line mobile paragraphs
  const baseSpeed = window.innerWidth < 500 ? 250 : 380;
  const speed = Math.max(baseSpeed, totalTextW / 5.4);

  const moveSeg = async (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    durMs: number,
    tfFn: (cx: number, cy: number) => string,
    onTick?: (cx: number, cy: number, dx: number, dy: number, justBit: boolean) => void,
  ) => {
    const t0 = performance.now();
    await new Promise<void>((res, rej) => {
      function step(now: number) {
        if (id !== runId) return rej('cancel');
        updateChomp(now);
        const justBit = biteTick;
        biteTick = false;
        const p = Math.min(1, (now - t0) / Math.max(1, durMs));
        const { dx, dy } = getDelta();
        syncClones(dx, dy);
        const cx = x0 + (x1 - x0) * p;
        const cy = y0 + (y1 - y0) * p;
        pac.style.transform = tfFn(cx + dx, cy + dy);
        onTick?.(cx, cy, dx, dy, justBit);
        if (p < 1) requestAnimationFrame(step);
        else res();
      }
      requestAnimationFrame(step);
    });
  };

  // Boustrophedon pass: even lines RIGHT->LEFT, odd lines LEFT->RIGHT
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const rtl = i % 2 === 0;
    const isFirst = i === 0;
    const isLast = i === lines.length - 1;
    const tf = rtl
      ? (x: number, y: number) => `translate(${x - pacSz / 2}px, ${y - pacSz / 2}px) scaleX(-1)`
      : (x: number, y: number) => `translate(${x - pacSz / 2}px, ${y - pacSz / 2}px)`;

    const padStart = isFirst ? Math.min(90, Math.max(48, window.innerWidth - ln.right + pacSz)) : pacSz * 0.45;
    const padEnd = isLast ? Math.min(110, Math.max(54, pacSz + 36)) : pacSz * 0.35;
    const sx = rtl ? Math.min(window.innerWidth + pacSz * 0.6, ln.right + padStart) : Math.max(-pacSz * 0.6, ln.left - padStart);
    const ex = rtl ? Math.max(-pacSz * 0.6, ln.left - padEnd) : Math.min(window.innerWidth + pacSz * 0.6, ln.right + padEnd);

    // Smooth entry snap if transitioning from previous line
    if (!isFirst) {
      const prev = lines[i - 1];
      const prevEdgeX = (i - 1) % 2 === 0 ? Math.max(8, prev.left - pacSz * 0.35) : Math.min(window.innerWidth - 8, prev.right + pacSz * 0.35);
      await moveSeg(
        prevEdgeX,
        prev.midY,
        prevEdgeX,
        ln.midY,
        190,
        (x, y) => `translate(${x - pacSz / 2}px, ${y - pacSz / 2}px) rotate(90deg)`,
      );
      if (Math.abs(sx - prevEdgeX) > 4) {
        await moveSeg(prevEdgeX, ln.midY, sx, ln.midY, Math.min(260, (Math.abs(sx - prevEdgeX) / speed) * 1000), tf);
      }
    }

    let eatenEdge = rtl ? ln.right + 2 : ln.left - 2;
    let lastCrumbX = eatenEdge;
    const dist = Math.abs(ex - sx);
    const dur = Math.max(420, (dist / speed) * 1000);

    await moveSeg(sx, ln.midY, ex, ln.midY, dur, tf, (cx, _cy, dx, dy, justBit) => {
      if (rtl) {
        const jawX = cx - mouthOffset;
        // Snap cut edge strictly on bite ticks (or once completely past the line)
        if (jawX < ln.left - 6) {
          eatenEdge = ln.left - 4;
        } else if (justBit && jawX < eatenEdge) {
          eatenEdge = jawX;
          if (eatenEdge <= ln.right && eatenEdge >= ln.left && Math.abs(eatenEdge - lastCrumbX) > 10) {
            lastCrumbX = eatenEdge;
            spawnCrumbs(eatenEdge + dx, ln.midY + dy, inkColor, 1, id);
          }
        }
        const cutRight = Math.max(0, baseRect.right - eatenEdge);
        clipLine(i, 0, cutRight);
      } else {
        const jawX = cx + mouthOffset;
        if (jawX > ln.right + 6) {
          eatenEdge = ln.right + 4;
        } else if (justBit && jawX > eatenEdge) {
          eatenEdge = jawX;
          if (eatenEdge >= ln.left && eatenEdge <= ln.right && Math.abs(eatenEdge - lastCrumbX) > 10) {
            lastCrumbX = eatenEdge;
            spawnCrumbs(eatenEdge + dx, ln.midY + dy, inkColor, -1, id);
          }
        }
        const cutLeft = Math.max(0, eatenEdge - baseRect.left);
        clipLine(i, cutLeft, 0);
      }
    });

    // Guarantee entire line is completely gone before moving on
    clipLine(i, 0, baseRect.width + 6);
  }

  clearInterval(wkInt);
  pac.remove();
  await wait(450, id);

  // Restore original paragraph cleanly with a soft fade-in
  lineHolders.forEach((h) => h.remove());
  lineHolders.length = 0;
  target.style.transition = 'opacity 420ms ease-out';
  target.style.opacity = '0';
  target.style.visibility = prevVis;
  void target.offsetWidth;
  target.style.opacity = prevOp || '1';
  await wait(460, id);
  resetAll();
}

async function playPacText(): Promise<void> {
  if (!ui) return;
  const match = ui.targets.pacText?.();
  if (!match?.el || !isVis(match.el)) return;
  await pacmanEatElement(match.el, Boolean(match.dark), match.label || 'Пэкман · ест абзац');
}

async function playPacSeats(): Promise<void> {
  if (!ui) return;
  const match = ui.targets.pacSeats?.();
  if (!match?.el || !isVis(match.el)) return;
  await pacmanEatElement(match.el, Boolean(match.dark), match.label || 'Пэкман · наличие мест');
}

// 2. SUPER MARIO BROS. (NES 1985): runs strictly on real button edge, NO floating brick!
async function playMario(): Promise<void> {
  if (!ui) return;
  resetAll();
  const id = runId;
  const match = ui.targets.mario?.();
  const btn = match?.el;
  if (!btn || !isVis(btn)) return;
  const dark = Boolean(match.dark);
  await jumpTo(btn, id);
  const br = btn.getBoundingClientRect();
  const px = 2;
  const smW = 16 * px;
  const smH = 16 * px;
  const floorY = Math.round(br.top);
  const L = Math.round(br.left + 8);
  const R = Math.round(br.right - 8);
  const mid = Math.round((L + R) / 2);
  const ol = dark ? 'egg-ol-dark' : 'egg-ol-light';
  setStatus(match.label || 'Марио · по кнопке');

  function pose(el: HTMLDivElement, key: string, x: number, botY: number) {
    el.innerHTML = SPR[key];
    el.style.width = `${smW}px`;
    el.style.height = `${smH}px`;
    el.style.transform = `translate(${x}px, ${botY - smH}px)`;
    el.style.transformOrigin = 'center bottom';
  }

  let mx = L;
  const m = spawn(SPR.SMB_SM_JUMP, mx, floorY - 56 - smH, smW, smH, ol);
  const t0 = performance.now();
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const p = Math.min(1, (n - t0) / 300);
      pose(m, 'SMB_SM_JUMP', mx, floorY - 56 * (1 - p * p));
      if (p < 1) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });

  [
    [-8, -6],
    [8, -6],
  ].forEach(([dx, dy]) => {
    const dp = rect(mx + smW / 2, floorY - 3, 4, 4, dark ? '#e2e8f0' : '#64748b');
    dp.animate(
      [
        { transform: `translate(${mx + smW / 2}px,${floorY - 3}px)`, opacity: 1 },
        { transform: `translate(${mx + smW / 2 + dx}px,${floorY + dy}px)`, opacity: 0 },
      ],
      { duration: 200, fill: 'forwards' }
    );
    setT(() => dp.remove(), 210, id);
  });

  const wSeq = ['SMB_SM_WALK1', 'SMB_SM_WALK2', 'SMB_SM_WALK3', 'SMB_SM_WALK2'];
  const tR = performance.now();
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const el = n - tR;
      const p = Math.min(1, el / 720);
      mx = L + (mid - smW / 2 - L) * p;
      const fi = Math.floor(el / 70) % 4;
      pose(m, wSeq[fi], mx, floorY + (fi === 1 ? -2 : 0));
      if (p < 1) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });

  tone(260, 640, 120, 'square', 0.05);
  const tJ = performance.now();
  let coined = false;
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const p = Math.min(1, (n - tJ) / 360);
      pose(m, 'SMB_SM_JUMP', mx, floorY - Math.sin(p * Math.PI) * 34);
      if (!coined && p > 0.45) {
        coined = true;
        tone(988, 1319, 170, 'square', 0.045);
        const coin = spawn(SPR.SMB_COIN1, mx + 8, floorY - 72, 16, 28, ol);
        const cSeq = ['SMB_COIN1', 'SMB_COIN2', 'SMB_COIN3', 'SMB_COIN4'];
        let cf = 0;
        const ci = setI(() => {
          cf = (cf + 1) % 4;
          coin.innerHTML = SPR[cSeq[cf]];
        }, 55, id);
        coin.animate(
          [
            { transform: `translate(${mx + 8}px,${floorY - 62}px)`, opacity: 1 },
            { transform: `translate(${mx + 8}px,${floorY - 96}px)`, opacity: 0 },
          ],
          { duration: 360, fill: 'forwards' }
        );
        setT(() => {
          clearInterval(ci);
          coin.remove();
        }, 370, id);
      }
      if (p < 1) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });

  btn.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(2px)' }, { transform: 'translateY(0)' }], {
    duration: 180,
  });

  const x1 = mx;
  const tR2 = performance.now();
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const el = n - tR2;
      const p = Math.min(1, el / 520);
      mx = x1 + (R - smW - x1) * p;
      const fi = Math.floor(el / 70) % 4;
      pose(m, wSeq[fi], mx, floorY + (fi === 1 ? -2 : 0));
      if (p < 1) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });

  tone(240, 560, 120, 'square', 0.045);
  const ox0 = mx;
  const tOff = performance.now();
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const dt = (n - tOff) / 1000;
      pose(m, 'SMB_SM_JUMP', ox0 + 85 * dt, floorY - 190 * dt + 0.5 * 1450 * dt * dt);
      if (dt > 0.36) m.style.opacity = String(Math.max(0, 1 - (dt - 0.36) / 0.16));
      if (dt < 0.54) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });
  resetAll();
}

// 3. BATTLE CITY TANK (DESKTOP ONLY >= 640px, shoots REAL line-through old price — NO fake wall!)
async function playTank(): Promise<void> {
  if (!ui) return;
  if (!isDesktop()) {
    setStatus('Танчик — только на ПК');
    return;
  }
  resetAll();
  const id = runId;
  const match = ui.targets.tank?.();
  const price = match?.el;
  if (!price || !isVis(price)) return;
  await jumpTo(price, id);
  const pr = price.getBoundingClientRect();
  const cy = Math.round(pr.top + pr.height / 2);
  const sz = 32;
  const onLeft = pr.left > 140;
  const startX = onLeft ? pr.left - 120 : pr.right + 88;
  const stopX = onLeft ? pr.left - sz - 34 : pr.right + 34;
  const aim = onLeft ? 90 : -90;
  const dir = onLeft ? 1 : -1;
  setStatus(match.label || 'Танчик · по старой цене');

  const tank = spawn(SPR.BC_SPAWN_1, startX, cy - sz / 2, sz, sz, 'egg-ol-light');
  for (let i = 0; i < 4; i++) {
    tank.style.opacity = i % 2 ? '0.4' : '1';
    await wait(60, id);
  }
  tank.style.opacity = '1';
  tank.innerHTML = SPR.BC_TANK_A;

  let lastTX = startX;
  const stamp = (x: number) => {
    if (Math.abs(x - lastTX) < 7) return;
    lastTX = x;
    [cy - 11, cy + 7].forEach((ty) => {
      const tr = rect(x + sz / 2 - 2, ty, 4, 4, 'rgba(30,41,59,0.72)');
      tr.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1700, fill: 'forwards' });
      setT(() => tr.remove(), 1720, id);
    });
  };

  let tf = 0;
  const ti = setI(() => {
    tf = 1 - tf;
    tank.innerHTML = tf ? SPR.BC_TANK_B : SPR.BC_TANK_A;
  }, 70, id);
  const t0 = performance.now();
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const p = Math.min(1, (n - t0) / 760);
      const x = startX + (stopX - startX) * p;
      tank.style.transform = `translate(${x}px,${cy - sz / 2}px) rotate(${aim}deg)`;
      stamp(x);
      if (p < 1) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });
  clearInterval(ti);
  await wait(160, id);

  tank.style.transform = `translate(${stopX - dir * 2}px,${cy - sz / 2}px) rotate(${aim}deg)`;
  const mx0 = onLeft ? stopX + sz : stopX - 6;
  const fl = rect(mx0, cy - 4, 8, 8, '#fff59d', 'border:1px solid #d97706;');
  tone(480, 140, 70, 'square', 0.055);
  setT(() => {
    fl.remove();
    tank.style.transform = `translate(${stopX}px,${cy - sz / 2}px) rotate(${aim}deg)`;
  }, 55, id);

  const tx = pr.left + pr.width / 2;
  const sh = rect(mx0, cy - 2, 6, 4, '#ffe100', 'border:1px solid #0f172a;');
  const dur = Math.max(55, (Math.abs(tx - mx0) / 420) * 1000);
  const s0 = performance.now();
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const p = Math.min(1, (n - s0) / dur);
      sh.style.transform = `translate(${mx0 + (tx - mx0) * p}px,${cy - 2}px)`;
      if (p < 1) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });
  sh.remove();

  noise(210, 0.055);
  const bm = spawn(SPR.BC_BOOM_1, tx - 18, cy - 18, 36, 36, 'egg-ol-light');
  ['BC_BOOM_1', 'BC_BOOM_2', 'BC_BOOM_3', 'BC_BOOM_4'].forEach((k, i) =>
    setT(() => {
      bm.innerHTML = SPR[k];
      bm.style.transform = `translate(${tx - 18}px,${cy - 18}px) scale(${i === 2 ? 1.3 : 1})`;
    }, i * 58, id)
  );
  setT(() => bm.remove(), 250, id);

  cleanups.push(() => {
    price.style.opacity = '';
    price.style.transition = '';
  });
  price.style.transition = 'opacity 140ms ease';
  price.style.opacity = '0';
  for (let i = 0; i < 10; i++) {
    const p = rect(tx, cy, 4, 4, i % 2 ? '#94a3b8' : '#ec9b44');
    const vx = (Math.random() - 0.5) * 150;
    const vy = -80 - Math.random() * 90;
    const p0 = performance.now();
    (function f(n: number) {
      if (id !== runId) return;
      const dt = (n - p0) / 1000;
      p.style.transform = `translate(${tx + vx * dt}px,${cy + vy * dt + 420 * dt * dt}px)`;
      p.style.opacity = String(Math.max(0, 1 - dt / 0.45));
      if (dt < 0.46) requestAnimationFrame(f);
      else p.remove();
    })(p0);
  }

  await wait(650, id);
  tank.style.transform = `translate(${stopX}px,${cy - sz / 2}px) rotate(${aim + 90}deg)`;
  await wait(100, id);
  tank.style.transform = `translate(${stopX}px,${cy - sz / 2}px) rotate(${aim + 180}deg)`;
  await wait(100, id);

  const tOut = setI(() => {
    tf = 1 - tf;
    tank.innerHTML = tf ? SPR.BC_TANK_B : SPR.BC_TANK_A;
  }, 70, id);
  const e0 = performance.now();
  await new Promise<void>((res, rej) => {
    function f(n: number) {
      if (id !== runId) return rej('cancel');
      const p = Math.min(1, (n - e0) / 680);
      const x = stopX + (startX - stopX) * p;
      tank.style.transform = `translate(${x}px,${cy - sz / 2}px) rotate(${aim + 180}deg)`;
      stamp(x);
      if (p < 1) requestAnimationFrame(f);
      else res();
    }
    requestAnimationFrame(f);
  });
  clearInterval(tOut);
  tank.remove();

  await wait(700, id);
  price.style.transition = 'opacity 500ms ease';
  price.style.opacity = '1';
  await wait(550, id);
  resetAll();
}

// 4. ARCADE EMERALD SNAKE (bright color pixel snake, strict 90° steps(1) around card border)
async function playSnake(): Promise<void> {
  if (!ui) return;
  resetAll();
  const id = runId;
  const match = ui.targets.snake?.();
  const card = match?.el;
  if (!card || !isVis(card)) return;
  await jumpTo(card, id);
  const r = card.getBoundingClientRect();
  const C = 16;
  const ox = Math.max(4, Math.floor(r.left / C) * C);
  const oy = Math.max(4, Math.floor(r.top / C) * C);
  const cols = Math.max(10, Math.min(Math.floor((window.innerWidth - ox - 6) / C), Math.round(r.width / C)));
  const rows = Math.max(8, Math.min(Math.floor((window.innerHeight - oy - 72) / C), Math.round(r.height / C)));
  setStatus(match.label || 'Змейка · цветная аркада');

  const path: Array<[number, number, number]> = [];
  for (let x = 0; x < cols; x++) path.push([x, 0, 0]);
  for (let y = 1; y < rows; y++) path.push([cols - 1, y, 90]);
  for (let x = cols - 2; x >= 0; x--) path.push([x, rows - 1, 180]);
  for (let y = rows - 2; y >= 1; y--) path.push([0, y, 270]);

  const foods = new Map<number, HTMLDivElement>();
  [0.14, 0.3, 0.48, 0.66, 0.84].forEach((k) => {
    const idx = Math.floor(path.length * k);
    const [cx, cy] = path[idx];
    foods.set(idx, spawn(SPR.AR_SN_APPLE, ox + cx * C, oy + cy * C, C, C));
  });

  let len = 3;
  const hist: Array<[number, number, number]> = [];
  const segs: HTMLDivElement[] = [];
  function draw() {
    while (segs.length < len) segs.push(spawn(segs.length === 0 ? SPR.AR_SN_HEAD : SPR.AR_SN_SEG, ox, oy, C, C));
    for (let i = 0; i < len; i++) {
      const [cx, cy, ang] = hist[hist.length - 1 - i] || hist[0];
      segs[i].style.transform = `translate(${ox + cx * C}px,${oy + cy * C}px) rotate(${i === 0 ? ang : 0}deg)`;
    }
  }

  const tick = Math.max(30, Math.floor(3400 / path.length));
  for (let i = 0; i < path.length; i++) {
    hist.push(path[i]);
    const f = foods.get(i);
    if (f) {
      f.remove();
      foods.delete(i);
      len++;
      tone(660, 1046, 70, 'square', 0.04);
      setStatus(`Змейка · LEN ${len}`);
    }
    draw();
    await wait(tick, id);
  }
  for (let p = 0; p < 2; p++) {
    segs.forEach((s) => (s.style.opacity = '0.5'));
    await wait(80, id);
    segs.forEach((s) => (s.style.opacity = '1'));
    await wait(80, id);
  }
  while (segs.length) {
    segs.shift()?.remove();
    await wait(40, id);
  }
  resetAll();
}

// 5. SPACE INVADERS (Taito 1978, DESKTOP ONLY on /aktsii/ dark #0d1a2b hero, NO white panel!)
async function playInvaders(): Promise<void> {
  if (!ui) return;
  if (!isDesktop()) {
    setStatus('Пришельцы — только на ПК');
    return;
  }
  resetAll();
  const id = runId;
  const match = ui.targets.invaders?.();
  const pill = match?.el;
  if (!pill || !isVis(pill)) return;
  await jumpTo(pill, id);
  const br = pill.getBoundingClientRect();
  const cx = br.left + br.width / 2;
  const px = 2;
  const cols = 6;
  setStatus(match.label || 'Space Invaders (1978)');

  const rowsSpec = [
    { w: 8 * px, h: 8 * px, a: 'SI_SQUID_W_A', b: 'SI_SQUID_W_B' },
    { w: 11 * px, h: 8 * px, a: 'SI_CRAB_A', b: 'SI_CRAB_B' },
    { w: 12 * px, h: 8 * px, a: 'SI_OCTO_A', b: 'SI_OCTO_B' },
  ];
  const colGap = 32;
  const formW = (cols - 1) * colGap + 24;
  let formX = Math.max(12, Math.min(window.innerWidth - formW - 12, cx - formW / 2));
  const formY = Math.max(66, br.top - 86);
  const aliens: Array<{ el: HTMLDivElement; r: number; sp: (typeof rowsSpec)[number]; dx: number; dy: number }> = [];
  for (let r = 0; r < 3; r++) {
    const sp = rowsSpec[r];
    for (let c = 0; c < cols; c++) {
      const dx = c * colGap + (24 - sp.w) / 2;
      const dy = r * 24;
      const el = spawn(SPR[sp.a], formX + dx, formY + dy, sp.w, sp.h);
      el.style.opacity = '0';
      aliens.push({ el, r, sp, dx, dy });
    }
  }
  for (let r = 0; r < 3; r++) {
    aliens.filter((a) => a.r === r).forEach((a) => (a.el.style.opacity = '1'));
    await wait(65, id);
  }

  cleanups.push(() => {
    pill.getAnimations().forEach((a) => a.cancel());
    pill.style.transform = '';
    pill.style.opacity = '';
    pill.style.transformOrigin = '';
  });

  const bass = [120, 110, 100, 90];
  let stepI = 0;
  let dir = 1;
  let alt = false;
  const march = () => {
    alt = !alt;
    formX += dir * 8;
    if (formX < 10 || formX + formW > window.innerWidth - 10) dir *= -1;
    aliens.forEach((a) => {
      a.el.innerHTML = SPR[alt ? a.sp.b : a.sp.a];
      a.el.style.transform = `translate(${formX + a.dx}px,${formY + a.dy}px)`;
    });
    tone(bass[stepI % 4], bass[stepI % 4], 55, 'square', 0.045);
    stepI++;
  };

  async function bomb(tx: number) {
    const y0 = formY + 66;
    const d = Math.max(18, br.top - y0);
    const l = spawn(SPR.SI_LASER_A, tx - 3, y0, 6, 14);
    let lf = 0;
    const li = setI(() => {
      lf = 1 - lf;
      l.innerHTML = SPR[lf ? 'SI_LASER_B' : 'SI_LASER_A'];
    }, 70, id);
    tone(900, 320, 80, 'square', 0.04);
    const t0 = performance.now();
    await new Promise<void>((res, rej) => {
      function f(n: number) {
        if (id !== runId) return rej('cancel');
        const p = Math.min(1, (n - t0) / Math.max(120, (d / 220) * 1000));
        l.style.transform = `translate(${tx - 3}px,${y0 + d * p}px)`;
        if (p < 1) requestAnimationFrame(f);
        else res();
      }
      requestAnimationFrame(f);
    });
    clearInterval(li);
    l.remove();
    noise(130, 0.05);
    const bm = spawn(SPR.SI_BOOM, tx - 13, br.top - 8, 26, 16);
    await wait(140, id);
    bm.remove();
  }

  for (let i = 0; i < 6; i++) {
    march();
    await wait(185, id);
  }
  await bomb(br.left + br.width * 0.78);
  pill.style.transformOrigin = '12% 50%';
  pill.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(14deg)' }, { transform: 'rotate(10deg)' }], {
    duration: 300,
    fill: 'forwards',
  });
  await wait(320, id);
  march();
  await bomb(br.left + br.width * 0.22);
  tone(520, 130, 260, 'square', 0.05);
  pill.animate(
    [
      { transform: 'rotate(10deg) translateY(0)', opacity: 1 },
      { transform: 'rotate(20deg) translateY(82px)', opacity: 0 },
    ],
    { duration: 420, easing: 'cubic-bezier(0.55,0,1,0.45)', fill: 'forwards' }
  );
  for (let i = 0; i < 3; i++) {
    march();
    await wait(115, id);
  }
  for (let r = 2; r >= 0; r--) {
    aliens.filter((a) => a.r === r).forEach((a) => a.el.remove());
    await wait(85, id);
  }
  pill.animate(
    [
      { transform: 'translateY(24px) rotate(0deg)', opacity: 0 },
      { transform: 'translateY(-3px) rotate(0deg)', opacity: 1, offset: 0.72 },
      { transform: 'translateY(0) rotate(0deg)', opacity: 1 },
    ],
    { duration: 380, fill: 'forwards' }
  );
  await wait(440, id);
  resetAll();
}

const RUNNERS: Record<EggName, () => Promise<void>> = {
  pacText: playPacText,
  pacSeats: playPacSeats,
  mario: playMario,
  tank: playTank,
  snake: playSnake,
  invaders: playInvaders,
};

export async function runEgg(name: EggName, opts: { auto?: boolean } = {}): Promise<void> {
  if (!ui) return;
  hideFinale();
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    setStatus('Отключено (reduced-motion)');
    return;
  }
  autoMode = Boolean(opts.auto);
  try {
    await RUNNERS[name]();
  } catch (e) {
    if (e !== 'cancel') console.error(e);
  } finally {
    autoMode = false;
  }

}

export async function runTour(order: EggName[]): Promise<void> {
  if (!ui) return;
  hideFinale();
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    showFinale();
    return;
  }
  for (const k of order) {
    if ((k === 'tank' || k === 'invaders') && !isDesktop()) continue;
    try {
      await RUNNERS[k]();
      await wait(260, runId);
    } catch (e) {
      if (e === 'cancel') return;
    }
  }
  showFinale();
}
