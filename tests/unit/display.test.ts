import { describe, expect, it } from "vitest";
import { editionDisplayTitle, stripDates, timerSecondsLeft } from "../../shared/display.ts";

describe("stripDates", () => {
  it("removes dates from titles and file names", () => {
    expect(stripDates("Kviz na slovo - 12. decembar 2019")).toBe("Kviz na slovo");
    expect(stripDates("8. 6. - Prvo poluvreme - pitanja.pptx")).toBe("Prvo poluvreme - pitanja.pptx");
    expect(stripDates("80. kviz - Prvo poluvreme - pitanja.pptx")).toBe("80. kviz - Prvo poluvreme - pitanja.pptx");
    expect(stripDates("Rešenja 12.12.2019.pptx")).toBe("Rešenja.pptx");
  });
  it("tells editions of a series apart without dates", () => {
    const all = [{ id: 1, series: "Kviz na slovo" }, { id: 2, series: "Kviz na slovo" }, { id: 3, series: "Kviz utorkom" }];
    expect(editionDisplayTitle({ id: 2, title: "Kviz na slovo - 5. mart 2020", series: "Kviz na slovo", number: null }, all)).toBe("Kviz na slovo · izdanje 2");
    expect(editionDisplayTitle({ id: 1, title: "x", series: "Kviz na slovo", number: "80" }, all)).toBe("Kviz na slovo · 80. kviz");
    expect(editionDisplayTitle({ id: 3, title: "Kviz utorkom - 4. februar 2020", series: "Kviz utorkom", number: null }, all)).toBe("Kviz utorkom");
  });
});

describe("timerSecondsLeft", () => {
  it("counts down from endsAt and freezes while paused", () => {
    expect(timerSecondsLeft(null, 0)).toBeNull();
    expect(timerSecondsLeft({ endsAt: 30_000 }, 2_500)).toBe(28);
    expect(timerSecondsLeft({ endsAt: 1_000 }, 5_000)).toBe(0);
    expect(timerSecondsLeft({ endsAt: 1_000, pausedLeftMs: 26_400 }, 99_000)).toBe(27);
  });
});
