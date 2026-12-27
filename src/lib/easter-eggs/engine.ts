import { SPR } from './sprites';

export type EggPage = 'home' | 'aktsii';
export type EggName = 'pacText' | 'pacSeats' | 'mario' | 'tank' | 'snake' | 'invaders';

interface EngineUI {
  fx: HTMLElement;
  statusEl: HTMLElement;
  soundCb: HTMLInputElement | null;
  finaleEl: HTMLElement | null;
  page: EggPage;
}

let ui: EngineUI | null = null;
let autoMode = false;
let runId = 0;
let audioCtx: AudioContext | null = null;
let finaleTimer: number | null = null;
const timers = new Set<number>();
const intervals = new Set<number>();
const cleanups: Array<() => void> = [];

const isDesktop = () => window.innerWidth >= 640;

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
    ui.statusEl.textContent = '';
  }
}

function setStatus(text: string): void {
  if (ui) ui.statusEl.textContent = text;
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

// 1. PAC-MAN: big (44px mob / 52px desk), slow, enters from RIGHT edge of screen,
//    eats entire real text/price/badge RIGHT->LEFT via clip-path (links stay intact!), exits LEFT edge.
async function pacmanEatElement(el: HTMLElement | null, dark: boolean, label: string): Promise<void> {
  if (!ui || !el) return;
  const target: HTMLElement = el;
  resetAll();
  const id = runId;
  await jumpTo(target, id);
  const r = target.getBoundingClientRect();
  const textMidY = r.top + r.height / 2;

  const pacSz = window.innerWidth < 500 ? 46 : 56;
  const outline = dark ? '' : 'egg-ol-light';
  const startX = Math.min(window.innerWidth + pacSz, r.right + pacSz + 60);
  const endX = Math.max(-pacSz, r.left - pacSz - 40);
  const dist = startX - endX;
  const speed = window.innerWidth < 500 ? 105 : 155;
  const dur = Math.min(7200, Math.max(3600, (dist / speed) * 1000));

  setStatus(label);
  const pac = spawn(SPR.PM_WIDE, startX, textMidY - pacSz / 2, pacSz, pacSz, outline);
  pac.style.setProperty('width', `${pacSz}px`, 'important');
  pac.style.setProperty('height', `${pacSz}px`, 'important');
  const frames = ['PM_CLOSED', 'PM_HALF', 'PM_WIDE', 'PM_HALF'];
  let fi = 0;
  setI(() => {
    fi = (fi + 1) % 4;
    pac.innerHTML = SPR[frames[fi]];
  }, 115, id);

  let wk = true;
  const wkInt = setI(() => {
    wk = !wk;
    tone(wk ? 290 : 410, wk ? 360 : 300, 80, 'triangle', 0.032);
  }, 260, id);

  const prevClip = target.style.clipPath;
  const prevTr = target.style.transition;
  target.style.transition = 'none';
  cleanups.push(() => {
    target.style.clipPath = prevClip;
    target.style.transition = prevTr;
  });

  const t0 = performance.now();
  await new Promise<void>((res, rej) => {
    function step(now: number) {
      if (id !== runId) return rej('cancel');
      const p = Math.min(1, (now - t0) / dur);
      const cx = startX - dist * p;
      pac.style.transform = `translate(${cx - pacSz / 2}px, ${textMidY - pacSz / 2}px) scaleX(-1)`;
      const cutRight = Math.max(0, r.right - cx - 2);
      target.style.clipPath = `inset(0 ${cutRight}px 0 0)`;
      if (p < 1) requestAnimationFrame(step);
      else res();
    }
    requestAnimationFrame(step);
  });

  clearInterval(wkInt);
  pac.remove();
  target.style.clipPath = `inset(0 ${r.width + 4}px 0 0)`;
  await wait(600, id);

  target.style.transition = 'clip-path 750ms ease-out';
  target.style.clipPath = 'inset(0 0 0 0)';
  await wait(800, id);
  resetAll();
}

async function playPacText(): Promise<void> {
  if (!ui) return;
  const pickLong = (sel: string) =>
    (Array.from(document.querySelectorAll(sel)).find((e) => isVis(e) && (e.textContent || '').trim().length > 40) as
      | HTMLElement
      | undefined) || null;
  const el =
    ui.page === 'home'
      ? pickLong('#shifts p') || pickLong('#economy p') || (document.querySelector('#hero h1') as HTMLElement | null)
      : pickLong('section[data-hero-bg] p') || (document.querySelector('h1') as HTMLElement | null);
  const dark = ui.page === 'aktsii' || Boolean(el?.closest('#hero'));
  await pacmanEatElement(el, dark, 'Пэкман · ест абзац');
}

async function playPacSeats(): Promise<void> {
  const candidates = Array.from(document.querySelectorAll('#shifts .flex, #shifts span, #shifts a')).filter(isVis);
  const el =
    candidates.find(
      (e) => /Бронь/i.test(e.textContent || '') && /₽/.test(e.textContent || '') && e.getBoundingClientRect().height < 64
    ) ||
    candidates.find((e) => /Бронь|мест|осталось/i.test(e.textContent || '') && (e.textContent || '').length < 40) ||
    (Array.from(document.querySelectorAll('span')).find((e) => isVis(e) && /10-я за/.test(e.textContent || '')) as
      | HTMLElement
      | undefined) ||
    null;
  await pacmanEatElement(el, Boolean(el?.closest('[data-hero-bg]')), 'Пэкман · наличие мест');
}

// 2. SUPER MARIO BROS. (NES 1985): runs strictly on real button edge, NO floating brick!
async function playMario(): Promise<void> {
  if (!ui) return;
  resetAll();
  const id = runId;
  const btn =
    Array.from(document.querySelectorAll('#hero .hero-shift-link--primary, #hero a.hero-shift-link')).find(
      (e) => isVis(e) && e.getBoundingClientRect().width >= 120
    ) ||
    Array.from(document.querySelectorAll('#shifts a, #shifts button')).find(
      (e) => isVis(e) && /Забронировать|Выбрать/i.test(e.textContent || '')
    );
  if (!btn || !(btn instanceof HTMLElement)) return;
  const dark = Boolean(btn.closest('#hero'));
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
  setStatus('Марио · по кнопке');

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
  const price =
    (Array.from(document.querySelectorAll('#shifts .line-through')).find((e) => isVis(e) && /₽/.test(e.textContent || '')) as
      | HTMLElement
      | undefined) ||
    (Array.from(document.querySelectorAll('#shifts [data-dynamic-price], #shifts span')).find(
      (e) => isVis(e) && /₽/.test(e.textContent || '') && e.children.length === 0
    ) as HTMLElement | undefined);
  if (!price) return;
  await jumpTo(price, id);
  const pr = price.getBoundingClientRect();
  const cy = Math.round(pr.top + pr.height / 2);
  const sz = 32;
  const onLeft = pr.left > 140;
  const startX = onLeft ? pr.left - 120 : pr.right + 88;
  const stopX = onLeft ? pr.left - sz - 34 : pr.right + 34;
  const aim = onLeft ? 90 : -90;
  const dir = onLeft ? 1 : -1;
  setStatus('Танчик · по старой цене');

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
  const card =
    ui.page === 'home'
      ? (Array.from(document.querySelectorAll('#stay article')).find(isVis) as HTMLElement | undefined)
      : (Array.from(document.querySelectorAll('#merch-open, img[src*="merch-hoodie"]')).find(isVis) as
          | HTMLElement
          | undefined);
  if (!card) return;
  await jumpTo(card, id);
  const r = card.getBoundingClientRect();
  const C = 16;
  const ox = Math.max(4, Math.floor(r.left / C) * C);
  const oy = Math.max(4, Math.floor(r.top / C) * C);
  const cols = Math.max(10, Math.min(Math.floor((window.innerWidth - ox - 6) / C), Math.round(r.width / C)));
  const rows = Math.max(8, Math.min(Math.floor((window.innerHeight - oy - 72) / C), Math.round(r.height / C)));
  setStatus('Змейка · цветная аркада');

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
  const pill = Array.from(document.querySelectorAll('section[data-hero-bg] .rounded-full')).find(
    (e) => isVis(e) && /10-я за/.test(e.textContent || '')
  ) as HTMLElement | undefined;
  if (!pill) return;
  await jumpTo(pill, id);
  const br = pill.getBoundingClientRect();
  const cx = br.left + br.width / 2;
  const px = 2;
  const cols = 6;
  setStatus('Space Invaders (1978)');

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
  (window as unknown as { trackGoal?: (g: string) => void }).trackGoal?.(`egg_play_${name}`);
  autoMode = Boolean(opts.auto);
  try {
    await RUNNERS[name]();
  } catch (e) {
    if (e !== 'cancel') console.error(e);
  } finally {
    autoMode = false;
  }

}

export async function runTour(page: EggPage): Promise<void> {
  if (!ui) return;
  hideFinale();
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    showFinale();
    return;
  }
  const seq: EggName[] = page === 'home' ? ['pacText', 'pacSeats', 'mario', 'tank', 'snake'] : ['invaders', 'pacText', 'snake'];
  for (const k of seq) {
    if ((k === 'tank' || k === 'invaders') && !isDesktop()) continue;
    try {
      await RUNNERS[k]();
      await wait(260, runId);
    } catch (e) {
      if (e === 'cancel') return;
    }
  }
  (window as unknown as { trackGoal?: (g: string) => void }).trackGoal?.('egg_tour_done');
  showFinale();
}
