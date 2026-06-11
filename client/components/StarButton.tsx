import { Star } from "lucide-react";
import { Tooltip } from "./Tooltip";

interface Props {
  on: boolean;
  onToggle: () => void;
}

// Star toggle living at the head of every row/card. Click to flip importance.
export function StarButton({ on, onToggle }: Props) {
  return (
    <Tooltip label={on ? "Starred — click to unstar" : "Star this item"}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className={[
          "shrink-0 cursor-pointer leading-none transition-colors duration-150 active:scale-90",
          on ? "text-amber-400" : "text-slate-300 hover:text-amber-300",
        ].join(" ")}
      >
        <Star size={16} fill={on ? "currentColor" : "none"} />
      </button>
    </Tooltip>
  );
}
