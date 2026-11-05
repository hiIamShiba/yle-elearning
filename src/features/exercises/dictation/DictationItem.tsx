import type { RefObject } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DictationPlayer } from "@/features/exercises/dictation/DictationPlayer";
import { DiffView } from "@/features/exercises/dictation/DiffView";
import type { DictationExercisePayload, SubmitDictationResult } from "@/features/exercises/dictation/types";

type Item = DictationExercisePayload["items"][number];
type Result = Extract<SubmitDictationResult, { ok: true }>["items"][number];

export function DictationItem({ item, response, onChange, result, pending, activePlayerRef }: {
  activePlayerRef: RefObject<{ cancel: () => void } | null>;
  item: Item; response: string; onChange: (value: string) => void; result?: Result; pending: boolean;
}) {
  const inputId = `response-${item.id}`;
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>Item {item.position}</CardTitle>
        {item.prompt && <p className="text-sm text-muted-foreground">{item.prompt}</p>}
      </CardHeader>
      <CardContent className="space-y-4">
        <DictationPlayer item={item} activePlayerRef={activePlayerRef} />
        {result ? (
          <div className="space-y-3">
            <p>Score: {Math.round(result.score * 100)}%</p>
            <p><strong>Transcript:</strong> {result.canonicalTranscript}</p>
            <DiffView diff={result.diff} />
          </div>
        ) : (
          <div className="grid gap-2">
            <label htmlFor={inputId} className="text-sm font-medium">Your answer for item {item.position}</label>
            <textarea id={inputId} value={response} onChange={(event) => onChange(event.target.value)} disabled={pending}
              maxLength={5000} rows={3} className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
