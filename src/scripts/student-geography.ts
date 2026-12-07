// Карта «Откуда приезжают в AIDACAMP». Догружается lazyOnVisible из
// StudentGeography.astro — до появления блока во вьюпорте не делаем ни
// getTotalLength/getPointAtLength, ни clientWidth: это layout-чтения,
// и на старте страницы они дают forced reflow (пункт в PageSpeed).
import { geography } from '../data/student-geography';

export default function initStudentGeography(): void {
  document.querySelectorAll<HTMLElement>('[data-geography]').forEach(widget => {
    if (widget.dataset.geoInit === '1') return;
    widget.dataset.geoInit = '1';
    const map = widget.querySelector<HTMLElement>('.geo-map');
    const toggle = widget.querySelector<HTMLButtonElement>('[data-motion-toggle]');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const routes = Array.from(widget.querySelectorAll<SVGGElement>('[data-route]')).map(group => ({
      group, path: group.querySelector<SVGPathElement>('.geo-route')!,
      traveller: group.querySelector<SVGGElement>('.geo-traveller')!,
      trails: Array.from(group.querySelectorAll<SVGCircleElement>('.geo-trail')),
      index: Number(group.dataset.route), mode: group.dataset.mode,
      // Длина пути — layout-чтение; считаем лениво при первом видимом кадре.
      length: 0,
    }));
    let chosen = 0, paused = false, visible = false, frame = 0, last = 0, elapsed = 0;
    const chosenRoutes = () => {
      const selected = routes.find(route => route.index === chosen);
      const defaults = [1, 3, 6];
      return selected ? [selected.index, ...defaults.filter(index => routes.find(route => route.index === index)?.mode !== selected.mode)] : defaults;
    };
    const paint = () => {
      const active = chosenRoutes();
      const anyEnabled = visible && !reduced.matches && routes.some(route => active.includes(route.index));
      // Нет анимированных маршрутов — не трогаем layout вообще.
      const scale = anyEnabled && map ? Number(map.dataset.mapWidth) / Math.max(map.clientWidth, 1) * .9 : 1;
      routes.forEach(route => {
        const enabled = active.includes(route.index) && !reduced.matches && visible;
        route.group.classList.toggle('selected', route.index === chosen);
        route.traveller.setAttribute('visibility', enabled ? 'visible' : 'hidden');
        if (!enabled) { route.trails.forEach(trail => trail.setAttribute('visibility', 'hidden')); return; }
        const duration = route.mode === 'plane' ? 14000 : route.mode === 'train' ? 18000 : 12000;
        const raw = (elapsed / duration + (route.mode === 'plane' ? .15 : .6)) % 1;
        const progress = .5 - Math.cos(Math.PI * raw) / 2;
        const arrived = progress >= .985;
        const opacity = arrived ? 0 : Math.min(1, raw * 10, (1 - progress) / .08);
        route.traveller.setAttribute('visibility', arrived ? 'hidden' : 'visible');
        route.traveller.setAttribute("opacity", String(opacity));
        if (!route.length) route.length = route.path.getTotalLength();
        const length = route.length;
        const point = route.path.getPointAtLength(progress * length);
        const next = route.path.getPointAtLength(Math.min(length, progress * length + 1));
        const angle = route.mode === 'plane' ? Math.atan2(next.y - point.y, next.x - point.x) * 180 / Math.PI : 0;
        const facing = route.mode !== 'plane' && next.x < point.x ? -1 : 1;
        route.traveller.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle}) scale(${scale * facing} ${scale})`);
        route.trails.forEach((trail, index) => {
          const t = progress - (index + 1) * .06;
          const position = route.path.getPointAtLength(Math.max(0, t) * length);
          trail.setAttribute('cx', String(position.x)); trail.setAttribute('cy', String(position.y));
          trail.setAttribute('r', String((index === 0 ? 2.5 : 1.8) * scale));
          trail.setAttribute('visibility', enabled && !arrived && t > 0 ? 'visible' : 'hidden');
          trail.setAttribute('opacity', String(opacity));
        });
      });
    };
    const tick = (time: number) => {
      frame = 0;
      if (!visible || paused || reduced.matches || document.hidden) { last = 0; return; }
      if (time - last >= 32) { if (last) elapsed += Math.min(80, time - last); last = time; paint(); }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      if (toggle) { toggle.disabled = reduced.matches; toggle.setAttribute('aria-pressed', String(paused)); toggle.textContent = reduced.matches ? 'Движение отключено' : paused ? 'Включить движение' : 'Приостановить движение'; }
      if (frame) cancelAnimationFrame(frame); frame = 0; last = 0;
      paint();
      if (visible && !paused && !reduced.matches && !document.hidden) frame = requestAnimationFrame(tick);
    };
    toggle?.addEventListener('click', () => { paused = !paused; sync(); });
    reduced.addEventListener('change', () => sync());
    document.addEventListener('visibilitychange', sync);
    if (map) { new IntersectionObserver(entries => { visible = entries[0].isIntersecting; sync(); }).observe(map); new ResizeObserver(paint).observe(map); }
    sync();
    widget.querySelectorAll<HTMLButtonElement>('[data-place]').forEach(button => {
      button.addEventListener('click', () => {
        const index = Number(button.dataset.place);
        const place = geography[index];
        if (!place) return;
        chosen = index; paint();
        widget.querySelectorAll('[data-place]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
        widget.querySelectorAll<HTMLElement>('[data-pin]').forEach(pin => pin.classList.toggle('active', Number(pin.dataset.pin) === index));
        const label = widget.querySelector('[data-geo-label]');
        const description = widget.querySelector('[data-geo-description]');
        if (label) label.textContent = place.label;
        if (description) description.textContent = place.description;
      });
    });
  });
}
