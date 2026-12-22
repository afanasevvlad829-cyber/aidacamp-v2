type Section = { target: HTMLElement; key: string; label: string };
type SectionView = { section: string; label: string };

const SECTION_SELECTOR = '[data-sm-section], [data-track-section]';
const MAX_SECTIONS = 36;
const SECTION_VISIBLE_MS = 1000;
const key = (value: string | null | undefined) => (value || '').match(/^[a-z0-9_-]{1,54}$/i)?.[0];

function stillVisible(target: Element): boolean {
  const rect = target.getBoundingClientRect();
  const height = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
  const width = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
  return width > 0 && rect.width > 0 && rect.height > 0 && (height * width / (rect.height * rect.width) >= 0.4 || height / window.innerHeight >= 0.4);
}

function sectionLabel(el: HTMLElement): string {
  return (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90);
}

function pageSections(): Section[] {
  const root = document.getElementById('main-content') || document.querySelector('main') || document.body;
  const sections: Section[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(SECTION_SELECTOR)) {
    const name = key(el.dataset.smSection || el.dataset.trackSection);
    if (!name) continue;
    const heading = el.matches('h1,h2,h3') ? el : el.querySelector<HTMLElement>('h1,h2,h3');
    sections.push({ target: el, key: name, label: heading ? sectionLabel(heading) : '' });
    if (sections.length === MAX_SECTIONS) return sections;
  }
  for (const [i, el] of Array.from(root.querySelectorAll<HTMLElement>('h1,h2')).entries()) {
    if (el.closest(`${SECTION_SELECTOR}, nav, dialog, aside, [hidden], [aria-hidden="true"]`)) continue;
    const name = key(el.id) || (el.tagName === 'H1' ? 'page_intro' : `heading_${i + 1}`);
    const label = sectionLabel(el);
    if (!label) continue;
    sections.push({ target: el, key: name, label });
    if (sections.length === MAX_SECTIONS) break;
  }
  return sections;
}

export function trackSectionViews(onView: (view: SectionView) => void): boolean {
  if (typeof IntersectionObserver !== 'function') return false;
  const sections = new Map(pageSections().map((section) => [section.target, section]));
  if (!sections.size) return false;
  const pending = new Map<Element, number>();
  const seen = new Set<string>();

  function clearPending(target: Element): void {
    window.clearTimeout(pending.get(target));
    pending.delete(target);
  }

  const thresholds = Array.from({ length: 21 }, (_, i) => i * 0.05);
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const section = sections.get(entry.target as HTMLElement);
      if (!section || seen.has(section.key)) continue;
      const height = entry.rootBounds?.height || window.innerHeight;
      const coverage = Math.max(entry.intersectionRatio, entry.intersectionRect.height / height);
      if (!entry.isIntersecting || entry.intersectionRect.width <= 0 || coverage < 0.4 || document.visibilityState !== 'visible') {
        clearPending(entry.target);
        continue;
      }
      if (pending.has(entry.target)) continue;
      pending.set(entry.target, window.setTimeout(() => {
        pending.delete(entry.target);
        if (document.visibilityState !== 'visible' || seen.has(section.key) || !stillVisible(entry.target)) return;
        seen.add(section.key);
        for (const other of sections.values()) {
          if (other.key !== section.key) continue;
          observer.unobserve(other.target);
          clearPending(other.target);
        }
        onView({ section: section.key, label: section.label });
      }, SECTION_VISIBLE_MS));
    }
  }, { threshold: thresholds });

  function resume(): void {
    for (const section of sections.values()) {
      if (!seen.has(section.key)) observer.observe(section.target);
    }
  }
  function pause(): void {
    observer.disconnect();
    for (const target of pending.keys()) clearPending(target);
  }
  if (document.visibilityState === 'visible') resume();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resume();
    else pause();
  });
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', () => {
    if (document.visibilityState === 'visible') resume();
  });
  return true;
}

export function trackedAction(el: Element): string | undefined {
  const explicit = key(el.closest<HTMLElement>('[data-sm-action]')?.dataset.smAction);
  if (explicit) return explicit;
  if (el.matches('[data-shift-link], [data-open-booking], [data-prompt-booking]')) return 'booking_open';
  if (el.matches('button[type="submit"], input[type="submit"]')) return 'form_submit_click';
  if (!(el instanceof HTMLAnchorElement)) return undefined;

  const href = el.getAttribute('href');
  if (!href) return undefined;
  if (/^(tel:|mailto:|tg:)/i.test(href)) {
    if (/^tel:/i.test(href)) return 'phone';
    if (/^mailto:/i.test(href)) return 'email';
    return 'telegram';
  }
  let target: URL;
  try { target = new URL(href, location.href); } catch { return undefined; }
  const host = target.hostname.replace(/^www\./, '');
  if (host === 't.me' || host === 'telegram.me') return 'telegram';
  if (host === 'wa.me' || host.endsWith('.whatsapp.com')) return 'whatsapp';
  if (host === 'max.ru') return 'max';
  if (target.origin !== location.origin) return undefined;
  if (/^#(?:prezapis|booking)(?:[-_]|$)/.test(target.hash) || /^\/zapisatsya(?:\/|$)/.test(target.pathname)) return 'booking';
  if (/^#ceny(?:[-_]|$)/.test(target.hash) || /^\/ceny(?:\/|$)/.test(target.pathname)) return 'pricing';
  if (/^#shifts(?:[-_]|$)/.test(target.hash) || /^\/(?:shifts|lager-na-leto)(?:\/|$)/.test(target.pathname)) return 'shifts';
  if (/^\/ask(?:\/|$)/.test(target.pathname)) return 'ask';
  if (/^\/tarif-trevozhniy-roditel(?:\/|$)/.test(target.pathname)) return 'anxious_parent';
  if (/^\/garantii(?:\/|$)/.test(target.pathname)) return 'guarantees';
  if (/^\/(?:korporativnye-lgoty|dlya-kompaniy)(?:\/|$)/.test(target.pathname)) return 'corporate';
  if (/^#economy(?:[-_]|$)/.test(target.hash)) return 'economy';
  if (/^#faq(?:[-_]|$)/.test(target.hash) || /^\/faq(?:\/|$)/.test(target.pathname)) return 'faq';
  if (/^#contacts(?:[-_]|$)/.test(target.hash) || /^\/kontakty(?:\/|$)/.test(target.pathname)) return 'contacts';
  return undefined;
}

export function markedSection(el: Element): string | undefined {
  const node = el.closest<HTMLElement>(SECTION_SELECTOR);
  return key(node?.dataset.smSection || node?.dataset.trackSection);
}
