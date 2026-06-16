import { describe, expect, it } from "vitest";
import { ageLabel, daysSince } from "./visuals";

// `daysSince` measures whole LOCAL calendar days, not a rolling 24h window, and
// against the working-day anchor (the SOD-confirmed day) when one is passed.
describe("daysSince", () => {
  it("counts calendar days, not elapsed 24h windows", () => {
    // 23:00 the day before the anchor → 1 day, even though < 24h elapsed by the
    // time the anchor's morning rolls around. The old rolling-window math read 0.
    const created = new Date(2026, 5, 15, 23, 0).toISOString(); // local 2026-06-15 23:00
    expect(daysSince(created, "2026-06-16")).toBe(1);
  });

  it("treats same-day timestamps as 0", () => {
    const created = new Date(2026, 5, 16, 1, 0).toISOString();
    expect(daysSince(created, "2026-06-16")).toBe(0);
  });

  it("spans multiple days from the anchor", () => {
    const created = new Date(2026, 5, 14, 9, 0).toISOString();
    expect(daysSince(created, "2026-06-16")).toBe(2);
  });

  it("stays fixed to the anchor regardless of wall clock", () => {
    // Same created instant, two different anchors → the age tracks the anchor,
    // so a long-running session past midnight doesn't drift.
    const created = new Date(2026, 5, 16, 9, 0).toISOString();
    expect(daysSince(created, "2026-06-16")).toBe(0);
    expect(daysSince(created, "2026-06-18")).toBe(2);
  });
});

describe("ageLabel", () => {
  it("renders 'today' for the anchor day", () => {
    const created = new Date(2026, 5, 16, 9, 0).toISOString();
    expect(ageLabel(created, "2026-06-16")).toBe("today");
  });

  it("renders 'Nd ago' for earlier days", () => {
    const created = new Date(2026, 5, 14, 9, 0).toISOString();
    expect(ageLabel(created, "2026-06-16")).toBe("2d ago");
  });
});
