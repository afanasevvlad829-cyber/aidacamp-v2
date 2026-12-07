// Сезонные канвас-эффекты (снег/сосульки/листья). Догружается лениво из
// SeasonalFX.astro — после load+3.5s или первого взаимодействия.
type ThemeKey = 'aidacamp' | 'codims' | 'ice' | 'vlada';
type SeasonMode =
  | 'off'
  | 'early_winter'
  | 'new_year'
  | 'late_winter'
  | 'thaw'
  | 'apr12'
  | 'may9'
  | 'summer'
  | 'autumn';

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  phase: number;
  rot: number;
  vrot: number;
  depth: number;
  isSpark: boolean;
  colorIdx: number;
  glyph: string | null;
  alpha: number;
}

interface Shard {
  type: 'icicle' | 'snow';
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  r: number;
  rot: number;
  vrot: number;
  life: number;
}

function resolveSeason(override: string | null): SeasonMode {
  const valid: SeasonMode[] = [
    'off', 'early_winter', 'new_year', 'late_winter', 'thaw', 'apr12', 'may9', 'summer', 'autumn'
  ];
  if (override && valid.includes(override as SeasonMode)) {
    return override as SeasonMode;
  }

  const now = new Date();
  const m = now.getMonth() + 1;
  const d = now.getDate();

  if (m === 12 && d <= 20) return 'early_winter';
  if ((m === 12 && d >= 21) || (m === 1 && d <= 10)) return 'new_year';
  if ((m === 1 && d >= 11) || m === 2) return 'late_winter';
  if (m === 3) return 'thaw';
  if (m === 4 && d === 12) return 'apr12';
  if (m === 5 && d >= 8 && d <= 10) return 'may9';
  if (m >= 6 && m <= 8) return 'summer';
  if ((m === 9 || m === 10) || (m === 11 && d <= 10)) return 'autumn';
  return 'off';
}

export function initSeasonalFX(): void {
  const canvas = document.getElementById('seasonal-fx-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  if (canvas.dataset.sfxInit === '1') return;
  canvas.dataset.sfxInit = '1';

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (/\/(portal|admin|pay|checkout|lk)\b/i.test(window.location.pathname)) return;

  const theme = (canvas.dataset.theme as ThemeKey) || 'aidacamp';
  const params = new URLSearchParams(window.location.search);
  const season = resolveSeason(params.get('season'));
  if (season === 'off' || season === 'may9') return;

  // DevTools Easter Egg on April 12
  if (season === 'apr12' && (theme === 'codims' || theme === 'aidacamp')) {
    console.info(
      '%c🚀 С Днём космонавтики! Поехали в код и приключения.',
      'color:#ec7c00;font-weight:bold;font-size:13px;'
    );
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isMobile = window.innerWidth < 768;
  const isPaper = theme === 'vlada';
  const isIce = theme === 'ice';
  const isBlueprintDark = isIce && !!document.querySelector('.hero-fx-blueprint');
  const bodyBg = getComputedStyle(document.body).backgroundColor;
  const rgbMatch = bodyBg.match(/\d+/g);
  const bodyLum = rgbMatch && rgbMatch.length >= 3
    ? (Number(rgbMatch[0]) * 299 + Number(rgbMatch[1]) * 587 + Number(rgbMatch[2]) * 114) / 1000
    : 255;
  const isDarkPage = isBlueprintDark || bodyLum < 128;
  const useLightIcicles = isDarkPage || theme === 'aidacamp';
  const accent =
    theme === 'aidacamp' ? '#ec9b44' :
    theme === 'codims' ? '#ec7c00' :
    theme === 'ice' ? '#1A9FD4' : '#ff3d18';

  const baseCounts: Record<SeasonMode, number> = {
    off: 0,
    may9: 0,
    early_winter: 38,
    new_year: 56,
    late_winter: 32,
    thaw: 12,
    apr12: 28,
    summer: theme === 'aidacamp' || theme === 'codims' ? 14 : 0,
    autumn: 18
  };

  const count = Math.round((baseCounts[season] || 0) * (isMobile ? 0.5 : 1) * (isPaper ? 0.65 : 1));
  if (count === 0 && season !== 'thaw' && season !== 'autumn') return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let paused = document.hidden;
  let lastTime = performance.now();
  const mouse = { x: -999, y: -999, active: false };
  const particles: Particle[] = [];
  const shards: Shard[] = [];
  const rocket = { x: -50, y: 220 };

  function resize(): void {
    dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas!.width = width * dpr;
    canvas!.height = height * dpr;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makeParticle(randomY: boolean): Particle {
    const depth = Math.random();
    const isSpark = season === 'new_year' && Math.random() < 0.16;
    const isLeaf = season === 'autumn';
    const isSpace = season === 'apr12';
    return {
      x: Math.random() * (width || 1200),
      y: randomY ? Math.random() * (height || 800) : -12,
      r: isIce ? 2.6 + depth * 4.4 : isLeaf ? 3.2 + depth * 3.2 : isPaper ? 1.6 + depth * 2 : 1.2 + depth * 2.8,
      vy: isSpace ? 0.08 + depth * 0.2 : (0.35 + depth * 1.05) * (isPaper ? 0.75 : 1),
      vx: (Math.random() - 0.5) * (isSpace ? 0.12 : 0.4),
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.025,
      depth,
      isSpark,
      colorIdx: Math.floor(Math.random() * 4),
      glyph: isPaper && (season === 'early_winter' || season === 'new_year' || season === 'late_winter') && Math.random() < 0.25
        ? (Math.random() < 0.5 ? '*' : '·')
        : null,
      alpha: 0.25 + depth * 0.55
    };
  }

  resize();
  for (let i = 0; i < count; i++) particles.push(makeParticle(true));

  // Attach tactile UI decor to primary CTA (and header icicles in New Year)
  function attachUIDecor(): void {
    if (isPaper) return; // Editorial layout stays clean from button caps/icicles

    const showCap = season === 'early_winter' || season === 'new_year';
    const showIcicles = season === 'new_year' || season === 'late_winter' || season === 'thaw';
    const showSprout = season === 'thaw';
    const showLeaves = season === 'autumn';

    // Сначала все layout-чтения (rect/computedStyle), потом все записи в DOM —
    // иначе каждый appendChild между чтениями гоняет принудительный reflow.
    let cta: HTMLElement | null = null;
    const primaryMatches = document.querySelectorAll(
      '[data-seasonal-cta], .btn-primary, a.btn-primary, button.btn-primary, a.hero-shift-link'
    );
    for (let i = 0; i < primaryMatches.length; i++) {
      const el = primaryMatches[i] as HTMLElement;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        cta = el;
        break;
      }
    }

    if (!cta) {
      const candidates = document.querySelectorAll('main section:first-of-type a, main section:first-of-type button');
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i] as HTMLElement;
        const rect = el.getBoundingClientRect();
        const bg = getComputedStyle(el).backgroundColor;
        if (rect.height >= 36 && rect.width >= 100 && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
          cta = el;
          break;
        }
      }
    }

    const cs = cta ? getComputedStyle(cta) : null;
    const header = showIcicles && !isMobile ? document.querySelector('header') : null;
    const headerNeedsIce = !!header && !header.querySelector('.sfx-icicles-header');
    const hs = headerNeedsIce ? getComputedStyle(header!) : null;

    if (headerNeedsIce) {
      if (hs!.position === 'static') header!.style.position = 'relative';
      const hIce = document.createElement('div');
      hIce.className = 'sfx-overlay sfx-icicles-header';
      const cTop = useLightIcicles ? 'rgba(224,242,254,0.88)' : 'rgba(56,189,248,0.45)';
      const cBot = useLightIcicles ? 'rgba(186,230,253,0.16)' : 'rgba(186,230,253,0.08)';
      const st = useLightIcicles ? 'rgba(255,255,255,0.55)' : 'rgba(14,116,144,0.35)';
      const tileSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 22" width="160" height="22"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${cTop}"/><stop offset="100%" stop-color="${cBot}"/></linearGradient></defs><path d="M4,0 L11,0 L7.8,15 Q7.5,16.5 7.2,15 Z M22,0 L27,0 L24.6,9 Q24.5,10 24.4,9 Z M38,0 L46,0 L42.3,19 Q42,21 41.7,19 Z M62,0 L68,0 L65.2,12 Q65,13.5 64.8,12 Z M84,0 L91,0 L87.8,17 Q87.5,18.5 87.2,17 Z M108,0 L113,0 L110.6,10 Q110.5,11 110.4,10 Z M126,0 L134,0 L130.3,20 Q130,21.5 129.7,20 Z M148,0 L154,0 L151.1,13 Q151,14 150.9,13 Z" fill="url(#g)" stroke="${st}" stroke-width="0.6"/></svg>`;
      hIce.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(tileSvg)}")`;
      header!.appendChild(hIce);
    }

    if (!cta || cta.dataset.sfxBound === '1') return;
    cta.dataset.sfxBound = '1';

    if (cs!.position === 'static') cta.style.position = 'relative';
    if (cs!.overflow === 'hidden') cta.style.overflow = 'visible';

    let capEl: HTMLElement | null = null;
    let iceEl: HTMLElement | null = null;
    let leavesEl: HTMLElement | null = null;

    if (showCap) {
      capEl = document.createElement('span');
      capEl.className = 'sfx-overlay sfx-snow-cap';
      const fill = isDarkPage || theme === 'aidacamp' ? '#ffffff' : '#f0f9ff';
      const stroke = isDarkPage || theme === 'aidacamp' ? 'rgba(186,230,253,0.85)' : 'rgba(56,189,248,0.55)';
      capEl.innerHTML = `<svg viewBox="0 0 200 16" preserveAspectRatio="none" style="width:100%;height:100%"><path d="M2,12 C14,2 32,2 48,8 C64,13 78,2 98,5 C118,8 134,1 154,6 C172,11 186,3 198,12 L198,14 C180,11 164,15 144,12 C122,9 102,15 80,12 C58,9 36,15 18,12 C10,11 5,13 2,12 Z" fill="${fill}" stroke="${stroke}" stroke-width="0.9"/></svg>`;
      cta.appendChild(capEl);
    }

    if (showIcicles) {
      iceEl = document.createElement('span');
      iceEl.className = 'sfx-overlay sfx-icicles-btn';
      iceEl.innerHTML = buildIciclesSVG(8, !useLightIcicles);
      cta.appendChild(iceEl);
    }

    if (season === 'thaw') {
      const drops = document.createElement('span');
      drops.className = 'sfx-overlay sfx-thaw-drops';
      drops.innerHTML = [0, 1, 2]
        .map(
          (i) =>
            `<span class="sfx-thaw-drop" style="--sfx-dur:${1.7 + i * 0.5}s;--sfx-delay:${i * 0.6}s"></span>`
        )
        .join('');
      cta.appendChild(drops);
    }

    if (showSprout) {
      const sprout = document.createElement('span');
      sprout.className = 'sfx-overlay sfx-sprout';
      sprout.innerHTML =
        '<svg viewBox="0 0 24 24" style="width:100%;height:100%" fill="none"><path d="M12 22 C12 15 12 11 12 8" stroke="#22c55e" stroke-width="2" stroke-linecap="round"/><path d="M12 13 C7 12 5 8 7 5 C10 6 12 9 12 13 Z" fill="#4ade80"/><path d="M12 10 C17 9 19 5 17 3 C14 4 12 7 12 10 Z" fill="#22c55e"/></svg>';
      cta.appendChild(sprout);
    }

    if (showLeaves) {
      leavesEl = document.createElement('span');
      leavesEl.className = 'sfx-overlay sfx-leaves';
      leavesEl.innerHTML =
        '<svg viewBox="0 0 120 18" style="width:100%;height:100%;overflow:visible"><ellipse cx="22" cy="10" rx="8" ry="4" transform="rotate(-18 22 10)" fill="#f59e0b"/><ellipse cx="78" cy="9" rx="7" ry="3.5" transform="rotate(22 78 9)" fill="#ea580c"/><ellipse cx="96" cy="11" rx="6" ry="3" transform="rotate(-10 96 11)" fill="#d97706"/></svg>';
      cta.appendChild(leavesEl);
    }

    let shaken = false;

    function shakeOff(): void {
      if (shaken) return;
      shaken = true;

      const rect = cta!.getBoundingClientRect();
      if (iceEl) {
        iceEl.style.opacity = '0';
        for (let i = 0; i < 7; i++) {
          shards.push({
            type: 'icicle',
            x: rect.left + 12 + ((rect.width - 24) * i) / 6,
            y: rect.bottom + 3,
            vx: (Math.random() - 0.5) * 2,
            vy: 0.6 + Math.random() * 1.6,
            w: 4 + Math.random() * 3,
            h: 8 + Math.random() * 7,
            r: 0,
            rot: (Math.random() - 0.5) * 0.4,
            vrot: (Math.random() - 0.5) * 0.14,
            life: 1
          });
        }
      }
      if (capEl) {
        capEl.style.opacity = '0';
        for (let i = 0; i < 14; i++) {
          shards.push({
            type: 'snow',
            x: rect.left + Math.random() * rect.width,
            y: rect.top - 2 + Math.random() * 6,
            vx: (Math.random() - 0.5) * 3,
            vy: -1.4 + Math.random() * 2,
            w: 0,
            h: 0,
            r: 1.5 + Math.random() * 2.4,
            rot: 0,
            vrot: 0,
            life: 1
          });
        }
      }
      if (leavesEl) {
        leavesEl.style.opacity = '0';
        leavesEl.style.transform = 'translate(26px, -14px) rotate(24deg)';
      }
    }

    cta.addEventListener('mouseenter', shakeOff);
    cta.addEventListener('click', (e: MouseEvent) => {
      if (shaken) return;
      shakeOff();
      const anchor = cta!.tagName === 'A' ? (cta as HTMLAnchorElement) : null;
      if (
        anchor &&
        anchor.href &&
        !anchor.getAttribute('href')?.startsWith('#') &&
        anchor.target !== '_blank' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey
      ) {
        e.preventDefault();
        window.setTimeout(() => {
          window.location.assign(anchor.href);
        }, 320);
      }
    });
  }

  function buildIciclesSVG(n: number, iceLight: boolean): string {
    const gid = `sfx-ig-${n}-${iceLight ? 'l' : 'd'}`;
    const cTop = iceLight ? 'rgba(26,159,212,0.48)' : 'rgba(224,242,254,0.85)';
    const cBot = iceLight ? 'rgba(186,230,253,0.12)' : 'rgba(186,230,253,0.18)';
    const stroke = iceLight ? 'rgba(13,123,170,0.35)' : 'rgba(255,255,255,0.5)';
    const w = 400;
    const step = w / n;
    let paths = '';
    for (let i = 0; i < n; i++) {
      const x = i * step + (i % 2 === 0 ? 4 : 10);
      const iw = 6 + ((i * 7) % 7);
      const ih = 10 + ((i * 11) % 15);
      paths += `<path d="M${x},0 L${x + iw},0 L${x + iw * 0.55},${ih} Q${x + iw * 0.5},${ih + 2} ${x + iw * 0.45},${ih} Z" fill="url(#${gid})" stroke="${stroke}" stroke-width="0.6"/>`;
    }
    return `<svg viewBox="0 0 ${w} 28" preserveAspectRatio="none" style="width:100%;height:100%"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${cTop}"/><stop offset="100%" stop-color="${cBot}"/></linearGradient></defs>${paths}</svg>`;
  }

  function drawCrystal(p: Particle, color: string): void {
    ctx!.save();
    ctx!.translate(p.x, p.y);
    ctx!.rotate(p.rot);
    ctx!.strokeStyle = color;
    ctx!.lineWidth = 1;
    ctx!.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      ctx!.moveTo(Math.cos(a) * p.r, Math.sin(a) * p.r);
      ctx!.lineTo(-Math.cos(a) * p.r, -Math.sin(a) * p.r);
    }
    ctx!.stroke();
    ctx!.restore();
  }

  let rafId = 0;

  function tick(now: number): void {
    if (paused) {
      rafId = 0;
      lastTime = now;
      return;
    }
    if (isMobile && now - lastTime < 32) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    rafId = requestAnimationFrame(tick);
    const dt = Math.min((now - lastTime) / 16.67, 2.5);
    lastTime = now;

    ctx!.clearRect(0, 0, width, height);

    if (season === 'apr12') {
      rocket.x += 2.4 * dt;
      rocket.y -= 0.7 * dt;
      if (rocket.x > width + 80) {
        rocket.x = -60;
        rocket.y = height * (0.4 + Math.random() * 0.45);
      }
      ctx!.save();
      ctx!.translate(rocket.x, rocket.y);
      ctx!.rotate(-0.28);
      ctx!.font = '18px sans-serif';
      ctx!.fillText('🚀', 0, 0);
      ctx!.restore();
    }

    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.vy += 0.28 * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.rot += sh.vrot * dt;
      sh.life -= 0.015 * dt;
      if (sh.life <= 0 || sh.y > height + 20) {
        shards.splice(i, 1);
        continue;
      }
      ctx!.save();
      ctx!.globalAlpha = Math.max(0, sh.life);
      ctx!.translate(sh.x, sh.y);
      ctx!.rotate(sh.rot);
      if (sh.type === 'icicle') {
        ctx!.fillStyle = isIce ? 'rgba(26,159,212,0.65)' : 'rgba(224,242,254,0.92)';
        ctx!.beginPath();
        ctx!.moveTo(-sh.w / 2, -sh.h / 2);
        ctx!.lineTo(sh.w / 2, -sh.h / 2);
        ctx!.lineTo(0, sh.h / 2);
        ctx!.closePath();
        ctx!.fill();
      } else {
        ctx!.fillStyle = isIce ? '#7dd3fc' : '#ffffff';
        ctx!.beginPath();
        ctx!.arc(0, 0, sh.r, 0, Math.PI * 2);
        ctx!.fill();
      }
      ctx!.restore();
    }

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.phase += 0.02 * dt;
      p.rot += p.vrot * dt;
      let windX = Math.sin(p.phase) * (0.22 + p.depth * 0.3);
      if (mouse.active) {
        const dx = p.x - mouse.x;
        const dy = p.y - mouse.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 85 && dist > 1) {
          const f = (1 - dist / 85) * 1.3 * (0.4 + p.depth);
          p.x += (dx / dist) * f * dt;
          p.y += (dy / dist) * f * 0.4 * dt;
        }
      }
      p.x += (p.vx + windX) * dt;
      p.y += p.vy * dt;
      if (p.y > height + 14) {
        p.y = -10;
        p.x = Math.random() * width;
      }
      if (p.x > width + 14) p.x = -10;
      if (p.x < -14) p.x = width + 10;

      ctx!.globalAlpha = p.alpha;
      if (isIce && (season === 'early_winter' || season === 'new_year' || season === 'late_winter')) {
        drawCrystal(p, isDarkPage ? 'rgba(186,230,253,0.72)' : 'rgba(26,159,212,0.52)');
      } else if (season === 'autumn') {
        ctx!.save();
        ctx!.translate(p.x, p.y);
        ctx!.rotate(p.rot);
        const cols = ['#f59e0b', '#ea580c', '#d97706', '#fbbf24'];
        ctx!.fillStyle = cols[p.colorIdx];
        ctx!.beginPath();
        ctx!.ellipse(0, 0, p.r, p.r * 0.48, 0, 0, Math.PI * 2);
        ctx!.fill();
        ctx!.restore();
      } else if (season === 'apr12') {
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(p.phase * 1.4));
        ctx!.globalAlpha = p.alpha * tw;
        ctx!.fillStyle = isPaper || isIce ? '#0D7BAA' : '#fef08a';
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, p.r * 0.7, 0, Math.PI * 2);
        ctx!.fill();
      } else if (season === 'thaw') {
        ctx!.fillStyle = isPaper || isIce ? 'rgba(13,123,170,0.4)' : 'rgba(125,211,252,0.65)';
        ctx!.beginPath();
        ctx!.ellipse(p.x, p.y, p.r * 0.45, p.r * 0.9, 0, 0, Math.PI * 2);
        ctx!.fill();
      } else if (season === 'summer') {
        ctx!.fillStyle = 'rgba(253,224,71,0.5)';
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, p.r * 0.85, 0, Math.PI * 2);
        ctx!.fill();
      } else if (p.glyph) {
        ctx!.fillStyle = 'rgba(11,10,8,0.34)';
        ctx!.font = `${Math.round(10 + p.depth * 5)}px monospace`;
        ctx!.fillText(p.glyph, p.x, p.y);
      } else {
        const onDarkHero = isDarkPage || (theme === 'aidacamp' && window.scrollY < 520 && p.y < 640);
        if (p.isSpark) {
          ctx!.fillStyle = accent;
          ctx!.globalAlpha = onDarkHero ? p.alpha : p.alpha * 0.65;
          ctx!.beginPath();
          ctx!.arc(p.x, p.y, onDarkHero ? p.r : p.r * 0.72, 0, Math.PI * 2);
          ctx!.fill();
        } else {
          ctx!.fillStyle = isPaper
            ? 'rgba(11,10,8,0.28)'
            : onDarkHero
              ? '#ffffff'
              : 'rgba(125,175,220,0.48)';
          ctx!.beginPath();
          ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx!.fill();
        }
      }
    }
    ctx!.globalAlpha = 1;
  }

  window.addEventListener('resize', resize);
  window.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.active = true;
  });
  document.addEventListener('visibilitychange', () => {
    paused = document.hidden;
    if (!paused && !rafId) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  });

  attachUIDecor();
  canvas.style.opacity = '1';
  rafId = requestAnimationFrame(tick);
}

