// Color themes for the app's accent palette.
//
// Each theme swaps the brand `--color-primary-*` ramp (and the editor's link /
// wikilink / hashtag accents) by overriding those CSS variables under a
// `html[data-theme="<id>"]` selector — the actual color values live in
// `client/index.css`. Because Tailwind v4 utilities (`bg-primary-500`, …)
// reference `var(--color-primary-500)`, swapping the attribute re-themes every
// `primary-*` usage with no component changes. Status colors stay fixed (they
// encode meaning, not brand — see `client/lib/visuals.ts`).
//
// This module only carries the picker metadata; it is NOT the source of truth
// for the palettes themselves.

export type ThemeId = "amber" | "ocean" | "forest" | "violet" | "rose";

export const DEFAULT_THEME: ThemeId = "amber";

// `swatch` is each theme's primary-500, used as the color sample in the picker.
export const THEMES: { id: ThemeId; label: string; swatch: string }[] = [
  { id: "amber", label: "Amber", swatch: "#f59e0b" },
  { id: "ocean", label: "Ocean", swatch: "#0ea5e9" },
  { id: "forest", label: "Forest", swatch: "#10b981" },
  { id: "violet", label: "Violet", swatch: "#8b5cf6" },
  { id: "rose", label: "Rose", swatch: "#f43f5e" },
];

const THEME_IDS = new Set<string>(THEMES.map((t) => t.id));

// Narrow an arbitrary settings value to a known ThemeId, falling back to the
// default for absent / unknown values (older settings files, a removed theme).
// Pure (no DOM) so `client/store/types.ts` — shared with the Node build — can
// pull `ThemeId` from here without dragging DOM types in. The runtime apply /
// cache helpers live in `client/lib/themeRuntime.ts`.
export function resolveTheme(value: string | undefined | null): ThemeId {
  return value && THEME_IDS.has(value) ? (value as ThemeId) : DEFAULT_THEME;
}
