import { useRef } from "react";

// A ref that always mirrors the latest render's `value` — the "live mirror"
// pattern for once-bound window listeners / dispatchers that must read fresh
// state without a stale closure. The assignment happens during render (NOT in
// an effect) on purpose: a keystroke arriving between render and effects must
// still see the fresh value. Never demote the assignment to a useEffect.
export function useLiveRef<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
