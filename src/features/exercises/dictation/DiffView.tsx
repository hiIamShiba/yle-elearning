import type { DiffEntry } from "@/features/exercises/dictation/types";

export function DiffView({ diff }: { diff: DiffEntry[] }) {
  return (
    <div className="flex flex-wrap gap-2" aria-label="Word feedback">
      {diff.map((entry, index) => {
        const label = entry.type === "substituted"
          ? `Substituted: ${entry.response}; expected: ${entry.expected}`
          : `${entry.type[0].toUpperCase()}${entry.type.slice(1)}: ${entry.type === "extra" ? entry.response : entry.expected}`;
        const color = entry.type === "correct" ? "bg-green-100 text-green-950 dark:bg-green-950 dark:text-green-100"
          : entry.type === "missing" ? "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
          : "bg-red-100 text-red-950 dark:bg-red-950 dark:text-red-100";
        return <span key={index} aria-label={label} className={`rounded px-2 py-1 text-sm ${color}`}>{label}</span>;
      })}
    </div>
  );
}
