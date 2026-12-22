// ═══════════════════════════════════════════════════════════
// INFINITE MARQUEE — карусель карточек смен (мобильный drag, dot-индикаторы)
// ═══════════════════════════════════════════════════════════
export function initShiftsMarquee(): void {
  const vp = document.querySelector<HTMLElement>('[data-shifts-marquee-vp]');
  const track = document.querySelector<HTMLElement>('[data-shifts-marquee-track]');
  if (!vp || !track) return;
  if (track.dataset.mqReady) return;
  track.dataset.mqReady = '1';

  const origItems = Array.from(track.querySelectorAll<HTMLElement>('.shifts-mq-item'));
  if (!origItems.length) return;

  // ── Адаптивная высота viewport на мобилке (без пустого поля под короткими карточками) ──
  const syncMobileHeight = () => {
    if (window.innerWidth >= 768) {
      vp.style.height = '';
      return;
    }
    const cs = getComputedStyle(track);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const vpCenter = track.scrollLeft + track.clientWidth / 2;

    let leftIdx = 0;
    for (let i = 0; i < origItems.length; i++) {
      const it = origItems[i];
      if (!it) continue;
      const center = it.offsetLeft + it.offsetWidth / 2;
      if (center <= vpCenter) leftIdx = i;
    }
    const rightIdx = Math.min(origItems.length - 1, leftIdx + 1);
    const leftItem = origItems[leftIdx];
    const rightItem = origItems[rightIdx];
    if (!leftItem || !rightItem) return;
    const leftH = leftItem.offsetHeight;
    const rightH = rightItem.offsetHeight;
    if (!leftH) return;

    let targetH = leftH;
    if (rightIdx !== leftIdx && rightH > 0) {
      const c1 = leftItem.offsetLeft + leftItem.offsetWidth / 2;
      const c2 = rightItem.offsetLeft + rightItem.offsetWidth / 2;
      const t = c2 > c1 ? Math.max(0, Math.min(1, (vpCenter - c1) / (c2 - c1))) : 0;
      targetH = leftH + (rightH - leftH) * t;
    }
    vp.style.height = `${Math.ceil(targetH + padY)}px`;
  };

  // Mobile initial scroll to active shift (index from data-carousel-initial)
  if (window.innerWidth < 768) {
    const initialIdx = parseInt(track.dataset.carouselInitial || '0', 10);
    if (initialIdx > 0 && origItems[initialIdx]) {
      requestAnimationFrame(() => {
        const item = origItems[initialIdx];
        const vw = window.innerWidth;
        track.scrollLeft = item.offsetLeft - (vw - item.offsetWidth) / 2;
        syncMobileHeight();
      });
    } else {
      syncMobileHeight();
    }
  }

  let rafId = 0;
  track.addEventListener('scroll', () => {
    if (window.innerWidth >= 768 || rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      syncMobileHeight();
    });
  }, { passive: true });

  window.addEventListener('resize', syncMobileHeight, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncMobileHeight());
    origItems.forEach((item) => ro.observe(item));
  }

  // ── Dot-индикаторы ───────────────────────────────────────
  const dotsContainer = document.querySelector<HTMLElement>('[data-shifts-dots]');
  const dotEls: HTMLElement[] = [];
  if (dotsContainer) {
    dotsContainer.innerHTML = '';
    origItems.forEach((_, i) => {
      const d = document.createElement('span');
      d.className = 'block h-2 rounded-full transition-all duration-300 ' + (i === 0 ? 'w-6 bg-primary' : 'w-2 bg-border');
      d.setAttribute('aria-hidden', 'true');
      dotsContainer.appendChild(d);
      dotEls.push(d);
    });

    const dotObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && (entry.intersectionRatio ?? 0) > 0.5) {
          const idx = origItems.indexOf(entry.target as HTMLElement);
          if (idx < 0) return;
          dotEls.forEach((d, di) => {
            const active = di === idx;
            d.className = 'block h-2 rounded-full transition-all duration-300 ' + (active ? 'w-6 bg-primary' : 'w-2 bg-border');
          });
        }
      });
    }, { root: vp, threshold: 0.5 });

    origItems.forEach((item) => dotObserver.observe(item));
  }

  // ── Mouse drag ───────────────────────────────────────────
  let isDragging = false;
  let dragStartX = 0;
  let dragScrollL = 0;

  track.addEventListener('mousedown', (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button')) return;
    isDragging = true;
    dragStartX = e.pageX - track.offsetLeft;
    dragScrollL = track.scrollLeft;
    track.classList.add('is-dragging');
  });
  document.addEventListener('mousemove', (e: MouseEvent) => {
    if (!isDragging) return;
    e.preventDefault();
    track.scrollLeft = dragScrollL - (e.pageX - track.offsetLeft - dragStartX);
  });
  document.addEventListener('mouseup', () => {
    if (!isDragging) return;
    isDragging = false;
    track.classList.remove('is-dragging');
  });
}
