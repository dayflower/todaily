import type { AppSettings, ComposerKey, ComposerKeyPair } from "../store/types";

// The send/newline key model for the composer + inline reply editor
// (SPEC#timeline). All combos are Enter-based, so the editor's `onEnter` hook
// (which receives the keydown event with its modifiers) can resolve every one;
// the type itself lives in `store/types.ts` so the main process stays DOM-free.

// All selectable keys, in the order they're offered in settings.
export const COMPOSER_KEYS: readonly ComposerKey[] = [
  "enter",
  "shift",
  "cmd",
  "option",
  "ctrl",
];

// macOS uses the modifier glyphs + the Return arrow; elsewhere spelled-out names
// + "Enter" (`cmd` is the Meta/Win key off macOS). The Return arrow carries a
// trailing U+FE0E (text variation selector) so it renders as a monochrome glyph
// rather than the color emoji ↩️, keeping it visually consistent with ⌘ / ⇧ / etc.
const RETURN = "↩︎";
const MAC_LABELS: Record<ComposerKey, string> = {
  enter: RETURN,
  shift: `⇧${RETURN}`,
  cmd: `⌘${RETURN}`,
  option: `⌥${RETURN}`,
  ctrl: `⌃${RETURN}`,
};

const OTHER_LABELS: Record<ComposerKey, string> = {
  enter: "Enter",
  shift: "Shift+Enter",
  cmd: "Win+Enter",
  option: "Alt+Enter",
  ctrl: "Ctrl+Enter",
};

export function composerKeyLabel(key: ComposerKey, isMac: boolean): string {
  return (isMac ? MAC_LABELS : OTHER_LABELS)[key];
}

// Dedupe + sort a key set into the canonical display order, for stable storage.
export function orderComposerKeys(keys: readonly ComposerKey[]): ComposerKey[] {
  return COMPOSER_KEYS.filter((k) => keys.includes(k));
}

// Which configured key does this Enter keypress carry? A press maps to exactly
// one key; the highest-priority modifier wins (so Cmd+Shift+Enter reads as
// `cmd`), and a bare Enter is `enter`.
export function comboOf(event: KeyboardEvent | null): ComposerKey {
  if (!event) return "enter";
  if (event.metaKey) return "cmd";
  if (event.ctrlKey) return "ctrl";
  if (event.altKey) return "option";
  if (event.shiftKey) return "shift";
  return "enter";
}

// The composer's resolved pair: the explicit `sendKeys` / `newlineKeys`, else
// derived from the legacy `enterToSend` boolean (default Enter-sends). `send`
// always falls back to a non-empty default (an empty set could never send); an
// empty `newline` is honored (everything non-send inserts a newline anyway).
export function resolveComposerKeys(
  settings: AppSettings | null | undefined,
): ComposerKeyPair {
  const legacy = settings?.enterToSend ?? true;
  const send = settings?.sendKeys?.length
    ? settings.sendKeys
    : legacy
      ? ["enter" as const]
      : ["shift" as const];
  const newline = settings?.newlineKeys ?? [legacy ? "shift" : "enter"];
  return { send: orderComposerKeys(send), newline: orderComposerKeys(newline) };
}

// The reply editor's resolved pair, plus whether it's tracking the composer.
// Reply send keys absent / null → match the composer; otherwise the explicit
// reply pair (each side independently falling back to the composer's).
export function resolveReplyKeys(
  settings: AppSettings | null | undefined,
  composer: ComposerKeyPair,
): { pair: ComposerKeyPair; matchesComposer: boolean } {
  const matchesComposer = settings?.replySendKeys == null;
  if (matchesComposer) return { matchesComposer, pair: composer };
  const send = settings?.replySendKeys?.length
    ? settings.replySendKeys
    : composer.send;
  const newline = settings?.replyNewlineKeys ?? composer.newline;
  return {
    matchesComposer,
    pair: {
      send: orderComposerKeys(send),
      newline: orderComposerKeys(newline),
    },
  };
}
