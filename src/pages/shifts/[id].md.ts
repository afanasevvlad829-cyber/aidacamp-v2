export const prerender = false;
import type { APIRoute } from 'astro';
import TurndownService from 'turndown';
import {
  displayShifts,
  shiftInfo,
  getAvailabilityLabel,
  getShiftSeason,
  shiftYearLabel,
  TRANSFER_PRICE_FMT,
  TRANSFER_PRICE_ROUNDTRIP_FMT,
} from '../../data/shifts';
import { getCurrentPrice, getTaxDeduction, getShiftPhase, fmtPrice } from '../../data/dynamicPrices';
import { getShiftLocation } from '../../data/locations';

const BASE = 'https://aidacamp.ru';

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
});

export const GET: APIRoute = ({ params }) => {
  const id = params.id ?? '';
  const shift = displayShifts.find((s) => s.id === id);

  if (!shift) {
    return new Response('Shift not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
    });
  }

  const info = shiftInfo[shift.id];
  const price = getCurrentPrice(shift.id);
  const priceFmt = price ? fmtPrice(price) : shift.price;
  const vychet = getTaxDeduction(shift.id);
  const vychetFmt = vychet ? fmtPrice(vychet) : null;
  const phase = getShiftPhase(shift.id);
  const availability = phase === 'upcoming' ? getAvailabilityLabel(shift) : 'Смена завершена';
  const season = getShiftSeason(shift);
  const yearLabel = shiftYearLabel(shift);
  const loc = getShiftLocation(shift);
  const locationText = loc
    ? `${loc.name} (${loc.shortPlace})`
    : 'Санаторий «Изумруд», Наро-Фоминский округ, 66 км от МКАД';

  const programMd = info?.html ? turndown.turndown(info.html) : shift.description;

  const body = `# ${shift.name} — ${season.adj} смена АйДаКемп ${yearLabel}

> ${shift.description}

Source: ${BASE}/shifts/${shift.id}/

## Ключевые параметры
- **Даты**: ${shift.dates} (${shift.startDate} — ${shift.endDate})
- **Длительность**: ${shift.duration}
- **Актуальная стоимость**: ${priceFmt}${vychetFmt ? ` (налоговый вычет 13% — до ${vychetFmt})` : ''}
- **Статус мест**: ${availability} (занято ${shift.occupied}, свободно ${shift.free})
- **Возраст**: 7–15 лет, группы до 8 человек
- **Площадка**: ${locationText}
- **Трансфер**: ${TRANSFER_PRICE_FMT} в одну сторону / ${TRANSFER_PRICE_ROUNDTRIP_FMT} туда и обратно
- **Включено**: проживание, 5-разовое питание, ежедневные IT-занятия, бассейн, спорт, медработник 24/7

## Программа и особенности смены
${programMd}
`;

  return new Response(body, {
    headers: {
      'Content-Type': 'text/markdown; charset=UTF-8',
      'Cache-Control': 'public, max-age=1800',
    },
  });
};
