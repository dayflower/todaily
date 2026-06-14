// Shared low-level utilities (REFACTOR-OVERVIEW #2).
//
// Helpers that were triplicated across store/memoryStore.ts /
// electron/main/store/service.ts / electron/main/export/dailyLog.ts (and a fourth
// localDayKey copy in components/DayGreeting.tsx). Centralized here so changes to
// the clone strategy or the day-key format have a single source of truth.
//
// Lives under client/domain/ so both the renderer (web tsconfig) and the Electron
// main process (node tsconfig, via ../../../client/domain/util) import the single
// source. No Node / DOM imports, so it stays pure-TS and shared across bundles.

// Defensive copy so callers can never mutate a store's internal records; every
// read returns a snapshot and every write copies its input.
export function clone<T>(value: T): T {
  return structuredClone(value);
}

// Current time as an ISO-8601 string.
export function now(): string {
  return new Date().toISOString();
}

// Local calendar-day key (YYYY-MM-DD), in the local timezone — used to record the
// day an EOD finalized and to key daily-log files (PLAN-WORKDAY).
export function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}
