import { describe, it, expect } from 'vitest';
import { getHeroShiftsBlock } from './heroShifts';
import { mainShifts, SUMMER_2027, PRICE_LETO_2027, DEPOSIT_LETO_2027, type Shift } from './shifts';

describe('getHeroShiftsBlock', () => {
  it('показывает раннюю бронь на лето и зиму в листе ожидания, когда свободных мест нет', () => {
    const block = getHeroShiftsBlock('2026-12-06', mainShifts, SUMMER_2027);
    expect(block.label).toBe('Раннее бронирование и лист ожидания');
    expect(block.links.length).toBeGreaterThanOrEqual(2);
    expect(block.links[0]).toMatchObject({
      kind: 'preregister',
      href: '/lager-na-leto/#prezapis',
      dates: `Лето 2027 · ${PRICE_LETO_2027} · бронь ${DEPOSIT_LETO_2027}`,
    });
    const winter = block.links.find((l) => l.href === '/shifts/shift-winter-1/');
    expect(winter).toBeDefined();
    expect(winter?.kind).toBe('waitlist');
    expect(winter?.dates).toContain('лист ожидания');
  });

  it('возвращает открытые смены с меткой «Идёт запись», когда есть свободные места', () => {
    const openShift: Shift = {
      ...mainShifts[0],
      free: 12,
      occupied: 8,
    };
    const block = getHeroShiftsBlock('2026-12-06', [openShift], SUMMER_2027);
    expect(block.label).toBe('Идёт запись');
    expect(block.links).toHaveLength(1);
    expect(block.links[0]).toMatchObject({
      kind: 'open',
      href: `/shifts/${openShift.id}/`,
    });
  });
});
