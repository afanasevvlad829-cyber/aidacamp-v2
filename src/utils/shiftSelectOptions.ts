import { getOpenShifts, getCurrentPrice } from '../data/dynamicPrices';
import { SUMMER_2027 } from '../data/shifts';

/** Опция смены для <select> калькуляторов. Цена/дни распарсены из строк shifts.ts. */
export interface ShiftOption {
  id: string;
  label: string;
  price: number;
  days: number;
  popular: boolean;
  href: string;
}

// Парсим цену из строки "74 900 ₽" и дни из "10 дней", чтобы не дублировать числа.
const parsePrice = (s: string) => parseInt(s.replace(/[^\d]/g, ''), 10) || 0;
const parseDays = (s: string) => parseInt(s, 10) || 0;

/**
 * Опции смен для калькуляторов вычета/выгоды.
 * Единый источник — data/shifts.ts (mainShifts + SUMMER_2027).
 * Смены со свободными местами идут первыми. Если ближайший заезд уже в листе ожидания
 * (free === 0), первыми и по умолчанию показываются смены Лета 2027, чтобы калькулятор
 * считал то, что реально можно забронировать сейчас.
 */
export function getShiftSelectOptions(): ShiftOption[] {
  const open = getOpenShifts();
  const seen = new Set<string>();

  const mapMain = (s: (typeof open)[number]): ShiftOption => {
    seen.add(s.id);
    const waitlistNote = s.free === 0 ? ' (лист ожидания)' : '';
    return {
      id: s.id,
      label: `${s.name} — ${s.dates}, ${s.duration}${waitlistNote}`,
      price: getCurrentPrice(s.id) ?? parsePrice(s.price),
      days: parseDays(s.duration),
      popular: s.free > 0 && (s.popular ?? false),
      href: `/shifts/${s.id}/`,
    };
  };

  const availableMain = open.filter((s) => s.free > 0).map(mapMain);
  const waitlistMain = open.filter((s) => s.free === 0).map(mapMain);

  const summerOptions: ShiftOption[] = SUMMER_2027
    .filter((s) => !seen.has(s.id))
    .map((s, idx) => ({
      id: s.id,
      label: `Лето 2027: ${s.name} — ${s.dates}, ${s.duration}`,
      price: parsePrice(s.price),
      days: parseDays(s.duration),
      popular: availableMain.length === 0 && idx === 0,
      href: '/lager-na-leto/',
    }));

  return [...availableMain, ...summerOptions, ...waitlistMain];
}
