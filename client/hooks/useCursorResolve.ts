import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useEffect,
} from "react";
import { resolveCursor } from "../domain/navigation";

// Keep a cursor valid as its list changes (toggle done, filter, delete, add):
// keep it if it still exists, else fall back to the entry now in its old slot —
// so it never points at a vanished row. The board / timeline / dailyTask / comment
// cursors all share this shape, differing only in their order + prev-ref + setter.
export function useCursorResolve(
  order: string[],
  prevRef: MutableRefObject<string[]>,
  setCursor: Dispatch<SetStateAction<string | null>>,
) {
  useEffect(() => {
    setCursor((cur) => resolveCursor(order, prevRef.current, cur));
    prevRef.current = order;
  }, [order, setCursor, prevRef]);
}
