import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useState,
} from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";

export interface ConfirmOptions {
  /** The headline question (e.g. `Delete "Foo"?`). */
  title: string;
  /** Optional supporting line below the title. Newlines render as line breaks. */
  body?: string;
  /** Confirm-button label (default "OK"). */
  confirmLabel?: string;
  /** Cancel-button label (default "Cancel"). */
  cancelLabel?: string;
  /** "danger" paints the confirm button red — used for deletes / destructive acts. */
  tone?: "default" | "danger";
}

/** Open a confirm dialog; resolves true on confirm, false on cancel / dismiss. */
export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

interface ConfirmRequest extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

const ConfirmContext = createContext<ConfirmFn | null>(null);
// Whether a confirm dialog is currently up — read by the keyboard hook so Tab
// pane-cycling stands down while the modal traps focus (same rationale as the
// showHelp / settingsOpen guards in cyclePane).
const ConfirmOpenContext = createContext<boolean>(false);

// The app-wide confirm surface, replacing `window.confirm`. Wraps the whole app
// (see main.tsx) so any component — and App's own mutators — can call
// `useConfirm()` to get an async `confirm()` that drives the single
// ConfirmDialog rendered here. Only one request is live at a time; a new call
// supersedes (and cancels) any pending one.
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);

  const confirm = useCallback<ConfirmFn>(
    (options) =>
      new Promise<boolean>((resolve) => {
        setRequest((prev) => {
          prev?.resolve(false); // abandon any superseded request
          return { ...options, resolve };
        });
      }),
    [],
  );

  const settle = useCallback((ok: boolean) => {
    setRequest((cur) => {
      cur?.resolve(ok);
      return null;
    });
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      <ConfirmOpenContext.Provider value={request !== null}>
        {children}
        {request && (
          <ConfirmDialog
            request={request}
            onConfirm={() => settle(true)}
            onCancel={() => settle(false)}
          />
        )}
      </ConfirmOpenContext.Provider>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const fn = useContext(ConfirmContext);
  if (!fn) {
    throw new Error("useConfirm must be used within a ConfirmProvider");
  }
  return fn;
}

export function useConfirmOpen(): boolean {
  return useContext(ConfirmOpenContext);
}
