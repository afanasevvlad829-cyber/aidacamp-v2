import {
  upcomingShifts,
  shiftDatesShort,
  getShiftBadge,
  SUMMER_2027,
  PRICE_LETO_2027,
  DEPOSIT_LETO_2027,
  type Shift,
  type ShiftBadge,
} from './shifts';

export interface HeroShiftLink {
  href: string;
  dates: string;
  name: string;
  badge: ShiftBadge;
  kind: 'open' | 'waitlist' | 'preregister';
  ariaLabel: string;
  analyticsGoal?: string;
}

export interface HeroShiftsBlock {
  label: string;
  links: HeroShiftLink[];
}

/**
 * Кнопки смен в hero на главной (Desktop + Mobile).
 * - Если есть предстоящие смены со свободными местами — показываем их (до 3) с меткой «Идёт запись».
 * - Если все предстоящие смены в листе ожидания (free === 0) — не оставляем hero пустым:
 *   выводим раннее бронирование на лето (из SUMMER_2027) и ближайшие смены в листе ожидания (зиму).
 */
export function getHeroShiftsBlock(
  today: string = new Date().toISOString().slice(0, 10),
  shifts: Shift[] = upcomingShifts(today),
  summerShifts: Shift[] = SUMMER_2027,
): HeroShiftsBlock {
  const open = shifts.filter((s) => s.free > 0).slice(0, 3);
  if (open.length > 0) {
    return {
      label: 'Идёт запись',
      links: open.map((s) => {
        const dates = shiftDatesShort(s);
        return {
          href: `/shifts/${s.id}/`,
          dates,
          name: s.name,
          badge: getShiftBadge(s),
          kind: 'open',
          ariaLabel: `${s.name}: ${dates}`,
        };
      }),
    };
  }

  const links: HeroShiftLink[] = [];
  const summerYear = summerShifts[0]?.startDate?.slice(0, 4);
  const summerPrice = summerShifts[0]?.price || PRICE_LETO_2027;

  if (summerYear) {
    links.push({
      href: '/lager-na-leto/#prezapis',
      dates: `Лето ${summerYear} · ${summerPrice} · бронь ${DEPOSIT_LETO_2027}`,
      name: `Лето ${summerYear}`,
      badge: { kind: 'icon', icon: 'bi-sun', label: `Лето ${summerYear}` },
      kind: 'preregister',
      ariaLabel: `Предварительное бронирование на лето ${summerYear} за ${DEPOSIT_LETO_2027}, ранняя цена ${summerPrice}`,
      analyticsGoal: 'summer_preregister_click',
    });
  }

  for (const s of shifts.slice(0, 2)) {
    const dates = shiftDatesShort(s);
    links.push({
      href: `/shifts/${s.id}/`,
      dates: `${dates} · лист ожидания`,
      name: s.name,
      badge: getShiftBadge(s),
      kind: 'waitlist',
      ariaLabel: `${s.name}: ${dates} (лист ожидания)`,
      analyticsGoal: 'waitlist_click',
    });
  }

  return {
    label: links.some((l) => l.kind === 'waitlist') ? 'Раннее бронирование и лист ожидания' : 'Раннее бронирование',
    links,
  };
}
