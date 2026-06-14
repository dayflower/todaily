// Shared low-level utilities (REFACTOR-OVERVIEW #2).
//
// Placeholder established in Phase 0 so later phases have a stable import target.
// Phase 1 moves the helpers currently triplicated across
// store/memoryStore.ts / electron/main/store/service.ts /
// electron/main/export/dailyLog.ts here:
//
//   clone(value)      — structuredClone-based defensive copy
//   now()             — current time as an ISO-8601 string
//   localDayKey(date) — local calendar-day key (YYYY-MM-DD)
//
// Lives under client/domain/ so both the renderer (web tsconfig) and the
// Electron main process (node tsconfig, via ../../../client/domain/util)
// import the single source. Intentionally empty until Phase 1.
export {};
