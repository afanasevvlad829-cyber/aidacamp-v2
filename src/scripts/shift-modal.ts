// shift-modal.ts — единая модалка смены с табами Описание/Календарь/Подробнее
import { trackGoal } from './analytics';
import { STORAGE_KEYS } from '../lib/storage';
import type { Shift } from '../data/shifts';

type TabName = 'description' | 'calendar' | 'info';

// ── Ленивая загрузка тяжёлого чанка (данные смен + календарь, ~25 КБ raw) ──
// Данные нужны только при реальном открытии модалки, поэтому не тянем их
// статически на каждую страницу — динамический import() при первом open()
// (тот же паттерн, что await import('../scripts/form-submit') в LeadForm).
type ShiftsData = typeof import('../data/shifts');
type CalendarMod = typeof import('./shift-calendar');

let shiftDataPromise: Promise<[ShiftsData, CalendarMod]> | null = null;
function loadShiftData(): Promise<[ShiftsData, CalendarMod]> {
  if (!shiftDataPromise) {
    shiftDataPromise = Promise.all([
      import('../data/shifts'),
      import('./shift-calendar'),
    ]);
  }
  return shiftDataPromise;
}

let initialized = false;

// Открытие из тонкого lazy-делегата в ShiftModal.astro: первый клик по триггеру
// догружает чанк и сразу открывает — без eager-инициализации на каждой странице.
let openImpl: ((id: string, tab: TabName) => void) | null = null;
export function openShiftModal(id: string, tab: TabName): void {
  initShiftModal();
  openImpl?.(id, tab);
}

export function initShiftModal() {
  const modalEl = document.getElementById('shift-modal');
  if (!modalEl) return;
  if (initialized) return;
  initialized = true;
  const modal = modalEl;

  const backdrop = modal.querySelector<HTMLElement>('[data-shift-modal-backdrop]')!;
  const panel = modal.querySelector<HTMLElement>('[data-shift-modal-panel]')!;
  const closeBtn = modal.querySelector<HTMLElement>('[data-shift-modal-close]')!;
  const handle = modal.querySelector<HTMLElement>('[data-shift-modal-handle]');

  const titleEl = modal.querySelector<HTMLElement>('[data-shift-modal-title]')!;
  const datesEl = modal.querySelector<HTMLElement>('[data-shift-modal-dates]')!;
  const durationEl = modal.querySelector<HTMLElement>('[data-shift-modal-duration]')!;
  const dateRangeEl = modal.querySelector<HTMLElement>('[data-shift-modal-daterange]')!;
  const barTaken = modal.querySelector<HTMLElement>('[data-shift-modal-bar-taken]')!;
  const barFree = modal.querySelector<HTMLElement>('[data-shift-modal-bar-free]')!;
  const occupiedEl = modal.querySelector<HTMLElement>('[data-shift-modal-occupied]')!;
  const freeEl = modal.querySelector<HTMLElement>('[data-shift-modal-free]')!;
  const descriptionEl = modal.querySelector<HTMLElement>('[data-shift-modal-description]')!;
  const calendarGrid = modal.querySelector<HTMLElement>('[data-shift-modal-calendar-grid]')!;
  const infoBody = modal.querySelector<HTMLElement>('[data-shift-modal-info-body]')!;
  const priceEl = modal.querySelector<HTMLElement>('[data-shift-modal-price]')!;
  const bookBtn = modal.querySelector<HTMLButtonElement>('[data-shift-modal-book]')!;

  // Блок возраста
  const ageQ = modal.querySelector<HTMLElement>('[data-shift-age-q]')!;
  const ageR = modal.querySelector<HTMLElement>('[data-shift-age-r]')!;
  const ageResult = modal.querySelector<HTMLElement>('[data-shift-age-result]')!;
  const ageBtns = Array.from(modal.querySelectorAll<HTMLButtonElement>('[data-shift-age-btn]'));

  const tabBtns = Array.from(
    modal.querySelectorAll<HTMLButtonElement>('[data-shift-modal-tab]'),
  );
  const contentPanels = Array.from(
    modal.querySelectorAll<HTMLElement>('[data-shift-modal-content]'),
  );

  let currentShiftId = '';

  // Загруженные модули (ставятся в open() до первого populate/showAgePeers)
  let shiftsData: ShiftsData | null = null;
  let calendarMod: CalendarMod | null = null;

  // Прелоад тяжёлого чанка по первому намерению (hover/touch на триггерах),
  // чтобы первый клик открывал модалку без паузы на догрузку чанка.
  const PRELOAD_TRIGGERS =
    '#shifts, [data-shift-calendar], [data-shift-info], [data-occupancy-shift], [data-shift-link]';
  function preloadOnIntent(e: Event) {
    const t = e.target as Element | null;
    if (!t || !(t instanceof Element) || !t.closest(PRELOAD_TRIGGERS)) return;
    loadShiftData();
    document.removeEventListener('pointerover', preloadOnIntent, true);
    document.removeEventListener('touchstart', preloadOnIntent, true);
  }
  document.addEventListener('pointerover', preloadOnIntent, { capture: true, passive: true });
  document.addEventListener('touchstart', preloadOnIntent, { capture: true, passive: true });

  function setTab(name: TabName) {
    tabBtns.forEach((btn) => {
      const active = btn.dataset.shiftModalTab === name;
      btn.setAttribute('aria-selected', String(active));
      btn.setAttribute('tabindex', active ? '0' : '-1');
      btn.classList.toggle('bg-primary', active);
      btn.classList.toggle('text-navy-950', active);
      btn.classList.toggle('text-slate-600', !active);
      btn.classList.toggle('hover:bg-slate-100', !active);
    });
    contentPanels.forEach((p) => {
      p.classList.toggle('hidden', p.dataset.shiftModalContent !== name);
    });
  }

  function populate(shift: Shift) {
    if (!shiftsData || !calendarMod) return; // open() всегда грузит модули до populate
    const { allShifts, shiftInfo, PEER_COUNTS } = shiftsData;
    const { renderCalendar } = calendarMod;
    currentShiftId = shift.id;
    titleEl.textContent = shift.name;
    datesEl.textContent = shift.dates;
    durationEl.textContent = shift.duration;
    dateRangeEl.textContent = shift.dates;

    const total = (shift.occupied + shift.free) || 1;
    const pct = Math.round((shift.occupied / total) * 100);
    barTaken.style.width = pct + '%';
    barFree.style.width = (100 - pct) + '%';
    occupiedEl.textContent = String(shift.occupied);
    freeEl.textContent = String(shift.free);

    descriptionEl.textContent = shift.description;
    priceEl.textContent = shift.price;

    // Завершённые смены (не найдены в allShifts, только в allShiftsIncludingArchived) —
    // модалка read-only, без брони.
    const isCompleted = !allShifts.some((s) => s.id === shift.id);
    bookBtn.classList.toggle('hidden', isCompleted);

    // Calendar
    renderCalendar(shift.startDate, shift.endDate, shift.name, calendarGrid, document.createElement('div'));

    // Info (rich html)
    const info = shiftInfo[shift.id];
    infoBody.innerHTML = info ? info.html : '<p class="text-slate-500">Подробности появятся скоро.</p>';

    // Фокусируем блок «По возрастам» на выбранный возраст
    const selectedAge = sessionStorage.getItem(STORAGE_KEYS.selectedAge) || localStorage.getItem(STORAGE_KEYS.userAgeGroup);
    if (selectedAge) {
      const ageGroups = infoBody.querySelectorAll<HTMLElement>('[data-age-group]');
      if (ageGroups.length) {
        ageGroups.forEach((el) => {
          if (el.dataset.ageGroup !== selectedAge) {
            el.style.display = 'none';
          } else {
            el.classList.remove('bg-slate-50', 'border-slate-200');
            el.classList.add('bg-orange-50', 'border-orange-200');
          }
        });
        // Заменяем заголовок раздела
        const title = infoBody.querySelector<HTMLElement>('[data-age-block-title]');
        if (title) title.textContent = `Программа для ${selectedAge} лет`;
      }
    }

    // Блок возраста: персонализацию показываем ТОЛЬКО если выбор сделан в этой сессии.
    // localStorage не читаем — иначе на первом визите сразу вылезает «X ребят
    // вашего возраста» без реального выбора (Fix 2026-04-20).
    const savedAge = sessionStorage.getItem(STORAGE_KEYS.selectedAge);
    if (savedAge && Object.values(PEER_COUNTS).some(s => s[savedAge] !== undefined)) {
      showAgePeers(shift.id, savedAge);
    } else {
      ageQ.classList.remove('hidden');
      ageR.classList.add('hidden');
      ageR.classList.remove('flex');
    }
  }

  function showAgePeers(shiftId: string, age: string) {
    if (!shiftsData) return; // кнопки возраста живут внутри модалки → данные уже загружены
    const { PEER_COUNTS } = shiftsData;
    // ⛔ ВЫКЛЮЧЕНО 07.09.2026 по решению владельца («и ровесников»).
    // Здесь был фолбэк: PEER_COUNTS[shiftId]?.[age] ?? PEER_COUNTS['shift-1']?.[age] ?? 8.
    // Для смен без данных он брал счётчик у Смены 1 (закончилась в июне), а если
    // и там пусто — подставлял число 8. То есть родителю показывалось выдуманное
    // социальное доказательство: у осенних и зимней смен occupied = 0, никто ещё
    // не забронировал. Теперь показываем ТОЛЬКО реальные данные, иначе молчим.
    const count = PEER_COUNTS[shiftId]?.[age];
    if (count === undefined) return;
    ageResult.textContent = `Уже едет ${count} ребят ${age} лет вашего возраста`;
    ageQ.classList.add('hidden');
    ageR.classList.remove('hidden');
    ageR.classList.add('flex');
  }

  // Клики по кнопкам возраста внутри модалки
  ageBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const age = btn.getAttribute('data-shift-age-btn') || '';
      if (!age) return;
      localStorage.setItem(STORAGE_KEYS.userAgeGroup, age);
      sessionStorage.setItem(STORAGE_KEYS.selectedAge, age);
      showAgePeers(currentShiftId, age);
      // Синхронизируем AgeBar — если ещё не выбран там (Fix 2026-04-20)
      document.dispatchEvent(new CustomEvent('age-personalize', { detail: { age } }));
      sessionStorage.setItem('age_bar_shown', '1');
      sessionStorage.setItem(STORAGE_KEYS.ageBarDismissed, '1');
      trackGoal('age_select', { age });
    });
  });

  function markShiftViewed(shiftId: string) {
    try {
      const key = 'ac:viewed_shifts';
      const existing: Array<{id: string; ts: number}> = JSON.parse(localStorage.getItem(key) || '[]');
      if (!existing.find((e) => e.id === shiftId)) {
        existing.push({ id: shiftId, ts: Date.now() });
        localStorage.setItem(key, JSON.stringify(existing));
      }
    } catch {}
  }

  let lastFocusedElement: HTMLElement | null = null;

  async function open(shiftId: string, tab: TabName) {
    lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Ленивая догрузка данных смен (~50 мс при холодном кэше; прелоад по hover
    // обычно успевает раньше клика) — см. loadShiftData() выше.
    [shiftsData, calendarMod] = await loadShiftData();
    const { allShifts, allShiftsIncludingArchived } = shiftsData;
    const shift = allShifts.find((s) => s.id === shiftId) || allShiftsIncludingArchived.find((s) => s.id === shiftId);
    if (!shift) return;
    markShiftViewed(shiftId);
    populate(shift);
    setTab(tab);

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    modal.removeAttribute('inert');
    document.body.style.overflow = 'hidden';

    requestAnimationFrame(() => {
      backdrop.classList.add('opacity-100');
      backdrop.classList.remove('opacity-0');
      panel.classList.remove('translate-y-full', 'md:translate-y-4', 'opacity-0');
      panel.classList.add('translate-y-0', 'md:translate-y-0', 'opacity-100');
      closeBtn.focus();
    });

    (window as any).trackGoal?.('shift_modal_open', { shift: shift.name, tab });
  }

  function close() {
    backdrop.classList.remove('opacity-100');
    backdrop.classList.add('opacity-0');
    panel.classList.add('translate-y-full', 'md:translate-y-4', 'opacity-0');
    panel.classList.remove('translate-y-0', 'md:translate-y-0', 'opacity-100');
    setTimeout(() => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      modal.setAttribute('inert', '');
      document.body.style.overflow = '';
      lastFocusedElement?.focus();
      lastFocusedElement = null;
    }, 300);
  }

  // Tab switching + ArrowLeft/ArrowRight keyboard navigation
  const tabsArr = Array.from(tabBtns);
  tabsArr.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.shiftModalTab as TabName;
      setTab(t);
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabsArr.length) % tabsArr.length;
      const nextBtn = tabsArr[nextIdx];
      setTab(nextBtn.dataset.shiftModalTab as TabName);
      nextBtn.focus();
    });
  });

  // Close handlers + Focus trap
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (modal.classList.contains('hidden')) return;
    if (e.key === 'Escape') {
      close();
      return;
    }
    if (e.key === 'Tab') {
      const focusable = Array.from(
        modal.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]')
      ).filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // Mobile swipe-down to close
  let touchStartY = 0;
  let touchDeltaY = 0;
  let dragging = false;

  function onTouchStart(e: TouchEvent) {
    if (window.innerWidth >= 768) return;
    touchStartY = e.touches[0].clientY;
    touchDeltaY = 0;
    dragging = true;
    panel.style.transition = 'none';
  }
  function onTouchMove(e: TouchEvent) {
    if (!dragging) return;
    touchDeltaY = e.touches[0].clientY - touchStartY;
    if (touchDeltaY > 0) {
      panel.style.transform = `translateY(${touchDeltaY}px)`;
    }
  }
  function onTouchEnd() {
    if (!dragging) return;
    dragging = false;
    panel.style.transition = '';
    panel.style.transform = '';
    if (touchDeltaY > 80) close();
  }
  handle?.addEventListener('touchstart', onTouchStart, { passive: true });
  handle?.addEventListener('touchmove', onTouchMove, { passive: true });
  handle?.addEventListener('touchend', onTouchEnd);

  // "Выбрать смену" → проксируем клик в существующий [data-shift-book] для открытия ShiftBookModal
  bookBtn.addEventListener('click', () => {
    const target = document.querySelector<HTMLButtonElement>(
      `[data-shift-book="${currentShiftId}"]`,
    );
    close();
    setTimeout(() => target?.click(), 320);
  });

  openImpl = (id, t) => { void open(id, t); };

  // === Клик по строке ShiftOccupancy + по inline shiftLinkHtml() ===
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('[data-occupancy-shift]');
    if (row) {
      const id = row.dataset.occupancyShift || '';
      if (id) {
        (window as any).trackGoal?.('check_places');
        open(id, 'description');
      }
      return;
    }
    const link = target.closest<HTMLElement>('[data-shift-link]');
    if (link) {
      const id = link.dataset.shiftLink || '';
      if (id) {
        (window as any).trackGoal?.('shift_link_click', { shiftId: id });
        open(id, 'description');
      }
    }
  });

  // === Event delegation на секции #shifts ===
  const shiftsSection = document.getElementById('shifts');
  if (!shiftsSection) return;

  shiftsSection.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;

    // Кнопка "Выбрать" — оставляем существующее поведение (ShiftBookModal)
    if (target.closest('[data-shift-book]')) return;

    // Кнопка календаря — открыть модалку на табе "Календарь"
    const calBtn = target.closest<HTMLElement>('[data-shift-calendar]');
    if (calBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = calBtn.dataset.shiftCalendar || '';
      open(id, 'calendar');
      return;
    }

    // Кнопка инфо — открыть модалку на табе "Подробнее"
    const infoBtn = target.closest<HTMLElement>('[data-shift-info]');
    if (infoBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = infoBtn.dataset.shiftInfo || '';
      open(id, 'description');
      return;
    }

    // Клик по карточке обрабатывается локально в ShiftCard.astro (открывает BookModal).
    // Здесь — только явные триггеры: data-shift-calendar / data-shift-info / event shift-modal-open.
  });
}
