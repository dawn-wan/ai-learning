import { describe, expect, it } from "vitest";
import { addDays, daysBetween, localDate, startOfLocalDay, weekday } from "./time";

describe("时间工具", () => {
  it("按时区取日期和当天 0 点", () => {
    const at = new Date("2026-12-22T17:30:00Z");
    expect(localDate("Asia/Shanghai", at)).toBe("2026-12-23");
    expect(localDate("America/Los_Angeles", at)).toBe("2026-12-22");
    expect(startOfLocalDay("Asia/Shanghai", "2026-12-23").toISOString()).toBe(
      "2026-12-22T16:00:00.000Z",
    );
    expect(startOfLocalDay("America/Los_Angeles", "2026-12-22").toISOString()).toBe(
      "2026-12-22T08:00:00.000Z",
    );
  });

  it("日期加减和星期", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysBetween("2026-12-22", "2027-01-01")).toBe(10);
    expect(weekday("2026-12-22")).toBe(2);
    expect(weekday("2026-12-27")).toBe(7);
  });
});
