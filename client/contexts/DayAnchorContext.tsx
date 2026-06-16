import { createContext, useContext } from "react";

// The working-day anchor as a local YYYY-MM-DD key: the SOD-confirmed day
// (SPEC#persistence), the canonical "today" against which the age labels
// ("today" / "Nd ago") are measured. App resolves it from `session.startedAt`
// and provides it here so the leaf rows (HorizonRow / ItemCard / ItemRow /
// ColdView / ArchivedView / DetailPage) read it without threading a prop through
// every pane (the same drilling-avoidance rationale as ReplySendKeyContext).
// `null` (no session yet, or no provider) means "use the wall-clock today" —
// the fallback `daysSince`/`ageLabel` already apply when no anchor is passed.
const DayAnchorContext = createContext<string | null>(null);

export const DayAnchorProvider = DayAnchorContext.Provider;

export function useDayAnchor(): string | null {
  return useContext(DayAnchorContext);
}
