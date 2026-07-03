// Date-folder granularity for the Markdown file tree (SPEC#persistence).
//
// `todo/` and `daily/` partition their files into date folders. This module is
// the source of truth for the choices (`none` / `year` / `month` / `day`), a
// resolver that narrows an arbitrary settings value to a known one, and the pure
// `dateDir` helper that turns date parts into the folder segment. The `todo/` and
// `daily/` granularities are chosen independently in Settings.
//
// Pure (no DOM / Node) so both the renderer (SettingsScreen) and the backend
// (`backend/store/vault.ts`) can import it; it mirrors the `themes.ts` shape.

export type SplitGranularity = "none" | "year" | "month" | "day";

// The historical default — keeps the pre-setting `YYYYMM` layout for anyone who
// never touches the option (and for older settings files with no value).
export const DEFAULT_SPLIT: SplitGranularity = "month";

// Picker metadata: `example` shows the resulting folder for a `todo/` file.
export const SPLIT_GRANULARITIES: {
  id: SplitGranularity;
  label: string;
  example: string;
}[] = [
  { id: "none", label: "No date folders", example: "todo/…" },
  { id: "year", label: "By year", example: "todo/2026/…" },
  { id: "month", label: "By month", example: "todo/202607/…" },
  { id: "day", label: "By day", example: "todo/20260703/…" },
];

const SPLIT_IDS = new Set<string>(SPLIT_GRANULARITIES.map((g) => g.id));

// Narrow an arbitrary settings value to a known granularity, falling back to the
// default for absent / unknown values (older settings files, a removed choice).
export function resolveSplit(
  value: string | undefined | null,
): SplitGranularity {
  return value && SPLIT_IDS.has(value)
    ? (value as SplitGranularity)
    : DEFAULT_SPLIT;
}

// The date-folder segment for a granularity, given zero-padded local date parts.
// `""` means no date folder (the file sits directly under `todo/` or `daily/`).
export function dateDir(
  g: SplitGranularity,
  p: { year: string; month: string; day: string },
): string {
  switch (g) {
    case "none":
      return "";
    case "year":
      return p.year;
    case "month":
      return `${p.year}${p.month}`;
    case "day":
      return `${p.year}${p.month}${p.day}`;
  }
}
