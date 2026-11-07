"use client";

import { useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { submitDictation } from "@/features/exercises/dictation/actions";
import { DictationItem } from "@/features/exercises/dictation/DictationItem";
import type { DictationExercisePayload, SubmitDictationResult } from "@/features/exercises/dictation/types";

export function DictationExercise({ payload }: { payload: DictationExercisePayload }) {
  const activePlayerRef = useRef<{ cancel: () => void } | null>(null);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Extract<SubmitDictationResult, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      try {
        const submitted = await submitDictation({ exerciseId: payload.exerciseId, answers: payload.items.map(item => ({ exerciseItemId: item.id, response: responses[item.id] ?? "" })) });
        if (!submitted.ok) { setError(submitted.error); return; }
        setResult(submitted);
      } catch {
        setError("Could not submit your answers. Please try again.");
      }
    });
  }

  return (
    <div className="flex flex-1 flex-col items-center px-6 py-16">
      <div className="w-full max-w-2xl space-y-6">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold">{payload.title}</h1>
          {payload.instructions && <p className="text-muted-foreground">{payload.instructions}</p>}
        </header>
        {result && <p role="status" className="font-medium">Overall score: {Math.round(result.score / result.maxScore * 100)}%</p>}
        {payload.items.map(item => <DictationItem key={item.id} item={item} activePlayerRef={activePlayerRef} response={responses[item.id] ?? ""}
          onChange={value => setResponses(previous => ({ ...previous, [item.id]: value }))}
          result={result?.items.find(graded => graded.exerciseItemId === item.id)} pending={pending} />)}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!result && <Button type="button" onClick={submit} disabled={pending}>{pending ? "Submitting..." : "Submit answers"}</Button>}
      </div>
    </div>
  );
}
