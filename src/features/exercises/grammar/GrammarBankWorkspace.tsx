"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { InlineItalicText } from "@/features/exercises/grammar/InlineItalicText";
import {
  submitStructuredExercise,
  type SubmitStructuredResult,
} from "@/features/exercises/structured/actions";

export function GrammarBankWorkspace({
  payload,
  linkedLessonId,
}: {
  payload: StructuredExercisePayload;
  linkedLessonId: string | null;
}) {
  const [activePartId, setActivePartId] = useState(payload.parts[0]?.id ?? "");
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [resultsByPart, setResultsByPart] = useState<Record<string, SubmitStructuredResult>>({});
  const [pending, startTransition] = useTransition();

  const activePart = payload.parts.find((part) => part.id === activePartId) ?? payload.parts[0];
  const partItems = activePart
    ? payload.items.filter((item) => item.partId === activePart.id)
    : [];
  const activeResult = activePart ? resultsByPart[activePart.id] : undefined;

  function handleSubmitPart(event: React.FormEvent) {
    event.preventDefault();
    if (!activePart) return;
    startTransition(async () => {
      const submission = await submitStructuredExercise({
        exerciseId: payload.exerciseId,
        partId: activePart.id,
        finalizationReason: "manual",
        metadata: { partKey: activePart.partKey, partTitle: activePart.title },
        responses: partItems.map((item) => ({
          exerciseItemId: item.id,
          text: responses[item.id] ?? "",
        })),
      });
      setResultsByPart((prev) => ({ ...prev, [activePart.id]: submission }));
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="space-y-3">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
          {linkedLessonId && (
            <Link
              href={`/learn/exercises/${linkedLessonId}`}
              className="inline-flex min-h-10 items-center rounded-xl border bg-card px-4 py-2 text-sm font-medium text-primary hover:bg-muted/50"
            >
              Review Learn theory
            </Link>
          )}
        </div>
        {payload.instructions && <p className="text-sm text-muted-foreground">{payload.instructions}</p>}
      </header>

      <nav aria-label="Grammar sections" className="flex flex-wrap gap-2">
        {payload.parts.map((part) => {
          const count = payload.items.filter((item) => item.partId === part.id).length;
          const isActive = part.id === activePart?.id;
          return (
            <Button
              key={part.id}
              type="button"
              size="sm"
              variant={isActive ? "default" : "outline"}
              onClick={() => setActivePartId(part.id)}
            >
              {part.title.replace(/^G01\s+/, "")} ({count})
            </Button>
          );
        })}
      </nav>

      {activePart && (
        <section className="space-y-5 rounded-xl border bg-card p-6">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold">{activePart.title}</h2>
              <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                {activePart.metadata.autoGraded === false ? "Self-check (model answers after response)" : "Auto-graded"}
              </span>
            </div>
            {activePart.instructions && (
              <p className="text-sm text-muted-foreground">{activePart.instructions}</p>
            )}
          </div>

          <form onSubmit={handleSubmitPart} className="space-y-4">
            {partItems.map((item, idx) => {
              const graded = activeResult?.ok
                ? activeResult.items.find((entry) => entry.exerciseItemId === item.id)
                : undefined;

              if (item.content.kind !== "short_text" && item.content.kind !== "self_check") {
                return null;
              }

              return (
                <article key={item.id} className="rounded-lg border bg-background p-4 space-y-3">
                  <label className="block space-y-2 text-sm">
                    <span className="font-medium">
                      {idx + 1}. {item.content.stem}
                    </span>
                    {item.content.sourceSentence && (
                      <p className="rounded-md bg-muted/40 px-3 py-2 text-sm leading-6">
                        <InlineItalicText text={item.content.sourceSentence} />
                      </p>
                    )}
                    <input
                      type="text"
                      value={responses[item.id] ?? ""}
                      onChange={(event) =>
                        setResponses((prev) => ({ ...prev, [item.id]: event.target.value }))
                      }
                      placeholder={
                        item.content.kind === "short_text"
                          ? (item.content.placeholder ?? "Type your answer...")
                          : "Write your combined/reduced sentence..."
                      }
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                    />
                  </label>

                  {graded && graded.feedback.mode === "normalized_text" && (
                    <p
                      role="status"
                      className={`text-xs font-medium ${graded.isCorrect ? "text-primary" : "text-destructive"}`}
                    >
                      {graded.isCorrect
                        ? `Correct! Accepted: ${graded.feedback.acceptedAnswers.join(" / ")}`
                        : `Incorrect. Accepted: ${graded.feedback.acceptedAnswers.join(" / ")}`}
                    </p>
                  )}

                  {graded && graded.feedback.mode === "self_check" && (
                    <div className="rounded-md bg-muted/40 p-3 text-xs space-y-1">
                      {graded.feedback.modelAnswers.length > 0 ? (
                        <>
                          <p className="font-semibold">
                            Reviewed model answers (self-check — excluded from automatic accuracy):
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {graded.feedback.modelAnswers.map((model, mIdx) => (
                              <li key={mIdx}>{model}</li>
                            ))}
                          </ul>
                          {graded.feedback.rubric && (
                            <p className="text-muted-foreground">{graded.feedback.rubric}</p>
                          )}
                        </>
                      ) : (
                        <p className="text-muted-foreground">
                          Write a response and submit to reveal the reviewed model answer.
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            <Button type="submit" disabled={pending}>
              {pending ? "Submitting…" : "Submit section"}
            </Button>
          </form>

          {activeResult && !activeResult.ok && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {activeResult.error}
            </p>
          )}
          {activeResult && activeResult.ok && (
            <div role="status" className="rounded-lg bg-primary/10 p-4 text-sm space-y-1">
              <p className="font-semibold">
                {activeResult.maxScore > 0
                  ? `Section saved: ${activeResult.score} / ${activeResult.maxScore}`
                  : "Self-check responses saved (excluded from automatic accuracy)."}
              </p>
              <Link href={`/history/${activeResult.attemptId}`} className="text-primary underline">
                View saved result
              </Link>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
