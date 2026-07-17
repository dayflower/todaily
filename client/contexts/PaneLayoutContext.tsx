import { createContext, useContext } from "react";

// The pane-layout flags the full-page views (Detail / DailyTask / Wiki / Daily
// notes and the Wiki / Tags / tag-search index pages) all need: the shared
// bottom Sub-pane collapse and the right-hand DailyTask-pane visibility. App
// owns the state (the keyboard hook also reads / toggles it via refs, so
// ownership stays there); this context only spares the pages the identical
// prop drilling. The board / Sub-pane *panes* keep taking their single
// `collapsed` prop directly — only the repeated quartet moves here.
export interface PaneLayout {
  /** Bottom Sub pane collapsed to its header bar (comments + activity together). */
  subPaneCollapsed: boolean;
  toggleBottom: () => void;
  /** Right-hand Daily tasks pane visibility. */
  dailyTasksVisible: boolean;
  toggleDailyTasks: () => void;
}

const PaneLayoutContext = createContext<PaneLayout | null>(null);

export const PaneLayoutProvider = PaneLayoutContext.Provider;

export function usePaneLayout(): PaneLayout {
  const ctx = useContext(PaneLayoutContext);
  if (!ctx) {
    throw new Error("usePaneLayout must be used within a PaneLayoutProvider");
  }
  return ctx;
}
