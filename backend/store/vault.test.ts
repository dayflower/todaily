import { describe, expect, test } from "vitest";
import type { TodoItem } from "../../client/domain/types";
import { Vault } from "./vault";

// A minimal item with a local-time creation instant (July 3, 2026, 09:05 local)
// so the derived path day is TZ-independent.
const item = (): TodoItem =>
  ({
    id: "item-1",
    title: "Ship it",
    createdAt: new Date(2026, 6, 3, 9, 5, 0).toISOString(),
  }) as TodoItem;

// A local-time day for the daily-log path (same day).
const day = new Date(2026, 6, 3, 9, 5, 0);

describe("Vault date-folder granularity", () => {
  test("defaults to month (the pre-setting YYYYMM layout)", () => {
    const vault = new Vault();
    expect(vault.itemPath(item())).toBe("todo/202607/20260703 Ship it.md");
    expect(vault.dailyPath(day)).toBe("daily/202607/20260703.md");
  });

  test("none → no date folder", () => {
    const vault = new Vault({ todo: "none", daily: "none" });
    expect(vault.itemDir(item())).toBe("todo");
    expect(vault.itemPath(item())).toBe("todo/20260703 Ship it.md");
    expect(vault.dailyDir(day)).toBe("daily");
    expect(vault.dailyPath(day)).toBe("daily/20260703.md");
  });

  test("todo and daily granularities are independent", () => {
    const vault = new Vault({ todo: "year", daily: "day" });
    expect(vault.itemPath(item())).toBe("todo/2026/20260703 Ship it.md");
    expect(vault.dailyPath(day)).toBe("daily/20260703/20260703.md");
  });

  test("day granularity for todo, month for daily", () => {
    const vault = new Vault({ todo: "day", daily: "month" });
    expect(vault.itemPath(item())).toBe("todo/20260703/20260703 Ship it.md");
    expect(vault.dailyPath(day)).toBe("daily/202607/20260703.md");
  });
});
