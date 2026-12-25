import { describe, expect, it } from "vitest";
import { isTrackedFormField } from "./session-map-behavior";

describe("isTrackedFormField", () => {
  it.each(["atlas-record-choice", "atlas-record-settings"])(
    "не считает настройку записи %s полем заявки",
    (id) => {
      expect(isTrackedFormField({ tagName: "INPUT", id })).toBe(false);
    },
  );

  it.each(["INPUT", "SELECT", "TEXTAREA"])(
    "учитывает %s с идентификатором и без него",
    (tagName) => {
      expect(isTrackedFormField({ tagName, id: "request" })).toBe(true);
      expect(isTrackedFormField({ tagName, id: "" })).toBe(true);
    },
  );

  it("не учитывает фокус на кнопке", () => {
    expect(isTrackedFormField({ tagName: "BUTTON", id: "cookieAccept" })).toBe(false);
  });
});
