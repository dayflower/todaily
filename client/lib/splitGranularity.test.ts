import { describe, expect, it } from "vitest";
import { DEFAULT_SPLIT, dateDir, resolveSplit } from "./splitGranularity";

const parts = { year: "2026", month: "07", day: "03" };

describe("dateDir", () => {
  it("returns an empty segment for `none` (no date folder)", () => {
    expect(dateDir("none", parts)).toBe("");
  });

  it("returns the year for `year`", () => {
    expect(dateDir("year", parts)).toBe("2026");
  });

  it("returns YYYYMM for `month`", () => {
    expect(dateDir("month", parts)).toBe("202607");
  });

  it("returns YYYYMMDD for `day`", () => {
    expect(dateDir("day", parts)).toBe("20260703");
  });
});

describe("resolveSplit", () => {
  it("passes through known granularities", () => {
    expect(resolveSplit("none")).toBe("none");
    expect(resolveSplit("year")).toBe("year");
    expect(resolveSplit("day")).toBe("day");
  });

  it("falls back to the default for absent / unknown values", () => {
    expect(resolveSplit(undefined)).toBe(DEFAULT_SPLIT);
    expect(resolveSplit(null)).toBe(DEFAULT_SPLIT);
    expect(resolveSplit("")).toBe(DEFAULT_SPLIT);
    expect(resolveSplit("weekly")).toBe(DEFAULT_SPLIT);
  });
});
