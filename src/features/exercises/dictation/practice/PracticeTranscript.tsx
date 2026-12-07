import { useRef, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useDictationAudio, type ActivePlayer } from "@/features/exercises/dictation/DictationPlayer";
import type { StudyLine } from "@/features/exercises/dictation/practice/types";
import type { DictationExercisePayload } from "@/features/exercises/dictation/types";

export function PracticeTranscript({ items, lines, error, busy, onStart, onRetry, activePlayerRef }: {
  items: DictationExercisePayload["items"];
  lines: StudyLine[] | null;
  error: string | null;
  busy: boolean;
  onStart: () => void;
  onRetry: () => void;
  activePlayerRef: RefObject<ActivePlayer | null>;
}) {
  const player = useDictationAudio(items[0], activePlayerRef);
  const lastPlayback = useRef<(() => void) | null>(null);
  const byId = new Map(items.map((item) => [item.id, item]));

  function playAt(index: number, continueAfter: boolean) {
    const line = lines?.[index];
    const item = line && byId.get(line.itemId);
    if (!item) return;
    lastPlayback.current = () => playAt(index, continueAfter);
    void player.play(item, { onEnd: continueAfter ? () => playAt(index + 1, true) : undefined });
  }

  return (
    <section className="space-y-5 rounded-xl border bg-card p-4 sm:p-6">
      {player.audio}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" onClick={onStart} disabled={busy}>Start dictation</Button>
        {lines ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => playAt(0, true)} disabled={busy}>
              <Icon name="headphones" />
              Play all
            </Button>
            <Button type="button" variant="outline" onClick={player.stop} disabled={!player.pending && !player.playingItemId}>Stop</Button>
          </div>
        ) : null}
      </div>
      {error ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">{error}</p>
          <Button type="button" variant="outline" onClick={onRetry} disabled={busy}>Retry transcript</Button>
        </div>
      ) : lines ? (
        <ol className="divide-y border-y">
          {lines.map((line, index) => {
            const playing = player.playingItemId === line.itemId;
            return (
              <li key={line.itemId} className={playing ? "bg-accent" : undefined}>
                <button type="button" onClick={() => playAt(index, false)} disabled={busy}
                  className="flex min-h-14 w-full items-center gap-3 p-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <span className="min-w-6 shrink-0 text-sm tabular-nums text-muted-foreground">{index + 1}.</span>
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className="sr-only">Play sentence {index + 1}. </span>
                    {line.speaker ? <strong className="mr-2 text-sm font-semibold">{line.speaker}</strong> : null}
                    {line.text}
                  </span>
                  {playing ? <span className="shrink-0 text-xs font-semibold text-primary">Playing</span>
                    : <Icon name="headphones" className="size-4 text-muted-foreground" />}
                </button>
              </li>
            );
          })}
        </ol>
      ) : <p role="status" className="text-sm text-muted-foreground">Loading transcript…</p>}
      {player.error ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">{player.error}</p>
          <Button type="button" variant="outline" disabled={busy}
            onClick={() => lastPlayback.current ? lastPlayback.current() : playAt(0, true)}>Retry audio</Button>
        </div>
      ) : null}
    </section>
  );
}
