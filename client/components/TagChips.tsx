interface Props {
  tags: string[];
}

export function TagChips({ tags }: Props) {
  if (tags.length === 0) return null;
  return (
    <span className="flex items-center gap-1">
      {tags.map((t) => (
        <span
          key={t}
          className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-500"
        >
          #{t}
        </span>
      ))}
    </span>
  );
}
