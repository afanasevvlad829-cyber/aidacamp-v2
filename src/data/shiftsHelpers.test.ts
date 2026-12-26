import { describe, it, expect } from "vitest";
import {
  getAvailabilityLevel,
  getAvailabilityLabel,
  getBookingCta,
  getShiftBadge,
  getShiftSeason,
  shiftYearLabel,
  upcomingShifts,
  lastCompletedShift,
  openShiftsDaysLabel,
  renderCard,
  daysNum,
  displayShifts,
  type Shift,
} from "./shifts";

const mk = (over: Partial<Shift>): Shift => ({
  id: "shift-t",
  name: "Тест",
  dates: "тестовые даты",
  duration: "7 дней",
  status: "идёт запись",
  statusType: "available",
  description: "",
  price: "10 000 ₽",
  free: 10,
  occupied: 0,
  startDate: "2027-01-01",
  endDate: "2027-01-07",
  ...over,
});

describe("getAvailabilityLevel / getAvailabilityLabel", () => {
  it("free <= 0 → soldout", () => {
    expect(getAvailabilityLevel({ free: 0, occupied: 5 })).toBe("soldout");
    expect(getAvailabilityLevel({ free: -1, occupied: 5 })).toBe("soldout");
  });
  it("заполненность ≥85% → low", () => {
    expect(getAvailabilityLevel({ free: 3, occupied: 17 })).toBe("low");
  });
  it("остальное → available", () => {
    expect(getAvailabilityLevel({ free: 10, occupied: 2 })).toBe("available");
  });
  it("occupied=0 → pct=0, available", () => {
    expect(getAvailabilityLevel({ free: 5, occupied: 0 })).toBe("available");
  });
  it("label: все три уровня", () => {
    expect(getAvailabilityLabel({ free: 0, occupied: 1 })).toBe("Мест нет");
    expect(getAvailabilityLabel({ free: 3, occupied: 17 })).toBe("Мало мест");
    expect(getAvailabilityLabel({ free: 10, occupied: 0 })).toBe("Места есть");
  });
});

describe("getBookingCta", () => {
  it("soldout → лист ожидания", () => {
    const cta = getBookingCta({ free: 0, occupied: 5 });
    expect(cta.isWaitlist).toBe(true);
  });
  it("доступно → обычная запись", () => {
    const cta = getBookingCta({ free: 10, occupied: 0 });
    expect(cta.isWaitlist).toBe(false);
  });
});

describe("getShiftBadge", () => {
  const iconBadge = (shift: Parameters<typeof getShiftBadge>[0]) => {
    const badge = getShiftBadge(shift);
    if (badge.kind !== 'icon') throw new Error('Expected icon badge');
    return badge;
  };
  it("нумерованная смена → номер", () => {
    expect(getShiftBadge({ id: "shift-3", startDate: "2026-06-01" })).toEqual({ kind: "num", text: "3" });
    expect(getShiftBadge({ id: "shift-2-1", startDate: "2026-06-01" })).toEqual({ kind: "num", text: "2.1" });
  });
  it("зимняя дата → снежинка", () => {
    const b = iconBadge({ id: "shift-winter", startDate: "2026-12-30" });
    expect(b.kind).toBe("icon");
    expect(b.label).toBe("Зимняя смена");
  });
  it("осенняя дата → кленовый лист", () => {
    expect(iconBadge({ id: "shift-autumn-2", startDate: "2026-11-15" }).label).toBe("Осенняя смена");
  });
  it("весенняя дата → цветок", () => {
    expect(iconBadge({ id: "shift-spring", startDate: "2027-04-01" }).label).toBe("Весенняя смена");
  });
  it("летняя/прочая дата → солнце", () => {
    expect(iconBadge({ id: "shift-x", startDate: "2027-07-01" }).label).toBe("Летняя смена");
  });
});

describe("getShiftSeason", () => {
  it("декабрь–февраль → зима", () => {
    expect(getShiftSeason({ startDate: "2027-01-15" }).nom).toBe("Зима");
    expect(getShiftSeason({ startDate: "2026-12-30" }).nom).toBe("Зима");
  });
  it("сентябрь–ноябрь → осень", () => {
    expect(getShiftSeason({ startDate: "2026-11-15" }).nom).toBe("Осень");
  });
  it("март–май → весна", () => {
    expect(getShiftSeason({ startDate: "2027-04-10" }).nom).toBe("Весна");
  });
  it("прочее → лето", () => {
    expect(getShiftSeason({ startDate: "2027-07-01" }).nom).toBe("Лето");
  });
});

describe("shiftYearLabel", () => {
  it("один год → год", () => {
    expect(shiftYearLabel({ startDate: "2027-06-10", endDate: "2027-06-23" })).toBe("2027");
  });
  it("смена через Новый год → 2026/2027", () => {
    expect(shiftYearLabel({ startDate: "2026-12-30", endDate: "2027-01-08" })).toBe("2026/2027");
  });
});

describe("upcomingShifts", () => {
  it("фильтрует прошедшие и сортирует по дате", () => {
    const farFuture = "9999-01-01";
    expect(upcomingShifts(farFuture)).toEqual([]);
    const all = upcomingShifts("2020-01-01");
    expect(all.length).toBeGreaterThanOrEqual(0);
    const sorted = [...all].sort((a, b) => a.startDate.localeCompare(b.startDate));
    expect(all.map(s => s.id)).toEqual(sorted.map(s => s.id));
  });
});

describe("lastCompletedShift", () => {
  it("дата до всех смен → null", () => {
    expect(lastCompletedShift("2000-01-01")).toBeNull();
  });
  it("дата после всех смен → последняя по endDate", () => {
    const s = lastCompletedShift("9999-01-01");
    const expected = displayShifts.reduce((l, x) => (x.endDate > l.endDate ? x : l));
    expect(s?.id).toBe(expected.id);
  });
});

describe("daysNum / openShiftsDaysLabel", () => {
  it("daysNum из строки и объекта", () => {
    expect(daysNum("13 дней")).toBe(13);
    expect(daysNum(mk({ duration: "7 дней" }))).toBe(7);
  });
  it("daysNum бросает на неразборчивом", () => {
    expect(() => daysNum("abc")).toThrow();
  });
  it("пустой список → пустая строка", () => {
    expect(openShiftsDaysLabel([])).toBe("");
  });
  it("вызов без аргумента при пустом mainShifts → непустая строка из SUMMER_2027", () => {
    expect(openShiftsDaysLabel()).toMatch(/^\d+(–\d+)? дн/);
  });
  it("одна длительность → «N дней»", () => {
    expect(openShiftsDaysLabel([mk({ duration: "7 дней" }), mk({ duration: "7 дней" })])).toBe("7 дней");
  });
  it("диапазон → «min–max дней»", () => {
    expect(openShiftsDaysLabel([mk({ duration: "7 дней" }), mk({ duration: "14 дней" })])).toBe("7–14 дней");
  });
});

describe("renderCard", () => {
  it("total и pct", () => {
    const r = renderCard(mk({ free: 2, occupied: 8 }));
    expect(r.total).toBe(10);
    expect(r.pct).toBe(80);
  });
  it("statusType short → amber", () => {
    const r = renderCard(mk({ statusType: "short" }));
    expect(r.badgeBg).toBe("bg-amber-100");
    expect(r.badgeText).toBe("text-amber-700");
  });
  it("statusType available → emerald", () => {
    const r = renderCard(mk({ statusType: "available" }));
    expect(r.badgeBg).toBe("bg-emerald-100");
  });
  it("highlighted меняет класс кнопки", () => {
    const h = renderCard(mk({ highlighted: true }));
    const n = renderCard(mk({ highlighted: false }));
    expect(h.btnClass).toContain("bg-primary");
    expect(n.btnClass).not.toContain("bg-primary");
  });
});
