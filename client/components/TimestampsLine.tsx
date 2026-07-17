import { formatDate } from "../lib/visuals";

// The muted, right-aligned "Created … · Updated …" line at the foot of the item,
// dailyTask, and wiki title bands. Each side renders only when present (a freshly
// created wiki page has neither until it is first saved); `className` carries the
// per-surface wrapper (the fixed band's border / padding, where applicable).
export function TimestampsLine({
  createdAt,
  updatedAt,
  className = "",
}: {
  createdAt?: string | null;
  updatedAt?: string | null;
  className?: string;
}) {
  return (
    <div
      className={["text-right text-xs text-slate-400", className]
        .filter(Boolean)
        .join(" ")}
    >
      {createdAt && <>Created {formatDate(createdAt)}</>}
      {createdAt && updatedAt && " · "}
      {updatedAt && <>Updated {formatDate(updatedAt)}</>}
    </div>
  );
}
