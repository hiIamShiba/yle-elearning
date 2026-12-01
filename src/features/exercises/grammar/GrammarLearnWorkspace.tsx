"use client";

import { PendingLink as Link } from "@/components/pending-link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import {
  recordStudyCompletion,
  submitStructuredExercise,
  type SubmitStructuredResult,
} from "@/features/exercises/structured/actions";

export function GrammarLearnWorkspace({
  payload,
  linkedBankId,
  assignmentId = null,
  previousReviewAttemptId = null,
}: {
  payload: StructuredExercisePayload;
  linkedBankId: string | null;
  assignmentId?: string | null;
  previousReviewAttemptId?: string | null;
}) {
  const theoryParts = payload.parts.filter((part) =>
    payload.items.some((item) => item.partId === part.id && item.itemKind === "theory_block"),
  );
  const checkpointPart = payload.parts.find((part) =>
    payload.items.some((item) => item.partId === part.id && item.itemKind === "question"),
  );
  const checkpointItems = checkpointPart
    ? payload.items.filter((item) => item.partId === checkpointPart.id && item.itemKind === "question")
    : [];

  const [responses, setResponses] = useState<Record<string, { optionId?: string; text?: string }>>({});
  const [studyStatus, setStudyStatus] = useState<string | null>(null);
  const [checkpointResult, setCheckpointResult] = useState<SubmitStructuredResult | null>(null);
  const [pending, startTransition] = useTransition();

  function handleMarkRead() {
    startTransition(async () => {
      const res = await recordStudyCompletion({
        exerciseId: payload.exerciseId,
        mode: "learn_theory",
        progress: { theoryBlocks: payload.items.filter((item) => item.itemKind === "theory_block").length },
      });
      setStudyStatus(res.ok ? "Theory progress saved (separate from checkpoint score)." : res.error);
    });
  }

  function handleSubmitCheckpoint(event: React.FormEvent) {
    event.preventDefault();
    if (!checkpointPart) return;
    startTransition(async () => {
      const res = await submitStructuredExercise({
        exerciseId: payload.exerciseId,
        partId: checkpointPart.id,
        assignmentId: assignmentId ?? undefined,
        metadata: { partKey: checkpointPart.partKey, partTitle: checkpointPart.title },
        responses: checkpointItems.map((item) => ({
          exerciseItemId: item.id,
          ...(responses[item.id] ?? {}),
        })),
      });
      setCheckpointResult(res);
    });
  }

  const bankHref = linkedBankId ? `/learn/exercises/${linkedBankId}` : "/learn/courses/b1-preliminary/GRAMMAR";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="space-y-3">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
          <Link
            href={bankHref}
            className="inline-flex min-h-10 items-center rounded-xl border bg-card px-4 py-2 text-sm font-medium text-primary hover:bg-muted/50"
          >
            Open full Exercise bank →
          </Link>
        </div>
        {payload.instructions && <p className="text-sm text-muted-foreground">{payload.instructions}</p>}
        {previousReviewAttemptId && (
          <Link
            href={`/history/${previousReviewAttemptId}`}
            className="inline-block text-xs font-medium text-primary underline underline-offset-4"
          >
            View latest result
          </Link>
        )}
      </header>

      <nav aria-label="Lesson sections" className="flex flex-wrap gap-2 rounded-xl border bg-card p-4">
        {theoryParts.map((part) => (
          <a
            key={part.id}
            href={`#${part.partKey}`}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-muted/60"
          >
            {part.title}
          </a>
        ))}
        {checkpointPart && (
          <a
            href={`#${checkpointPart.partKey}`}
            className="rounded-lg bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
          >
            {checkpointPart.title}
          </a>
        )}
      </nav>

      <div className="space-y-6">
        {theoryParts.map((part) => {
          const blocks = payload.items.filter(
            (item) => item.partId === part.id && item.content.kind === "theory_block",
          );
          return (
            <section key={part.id} id={part.partKey} className="space-y-4 rounded-xl border bg-card p-6">
              <div>
                <h2 className="text-xl font-semibold">{part.title}</h2>
                {part.instructions && <p className="mt-1 text-sm text-muted-foreground">{part.instructions}</p>}
              </div>

              {blocks.map((block) => {
                if (block.content.kind !== "theory_block") return null;
                return (
                  <article key={block.id} className="space-y-3 rounded-lg border bg-background p-5 text-sm">
                    <h3 className="text-base font-semibold">{block.content.heading}</h3>
                    <p className="whitespace-pre-wrap leading-6">{block.content.body}</p>
                    {block.content.table && (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b">
                              {block.content.table.headers.map((header) => (
                                <th key={header} className="py-2 pr-4 font-semibold">
                                  {header}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {block.content.table.rows.map((row, rowIdx) => (
                              <tr key={rowIdx} className="border-b last:border-0">
                                {row.map((cell, cellIdx) => (
                                  <td key={cellIdx} className="py-2 pr-4 align-top">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {block.content.examples?.length ? (
                      <div className="space-y-1 rounded-md bg-muted/40 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Examples
                        </p>
                        <ul className="list-disc pl-5 space-y-1">
                          {block.content.examples.map((ex, idx) => (
                            <li key={idx}>{ex}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {block.content.callout && (
                      <p className="rounded-md bg-primary/10 p-3 text-xs font-medium">{block.content.callout}</p>
                    )}
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <Button type="button" variant="outline" disabled={pending} onClick={handleMarkRead}>
          Mark theory read
        </Button>
        {studyStatus && (
          <p role="status" className="text-sm text-primary">
            {studyStatus}
          </p>
        )}
      </div>

      {checkpointPart && checkpointItems.length > 0 && (
        <section id={checkpointPart.partKey} className="space-y-5 rounded-xl border bg-card p-6">
          <div>
            <h2 className="text-xl font-semibold">{checkpointPart.title}</h2>
            {checkpointPart.instructions && (
              <p className="mt-1 text-sm text-muted-foreground">{checkpointPart.instructions}</p>
            )}
          </div>

          <form onSubmit={handleSubmitCheckpoint} className="space-y-4">
            {checkpointItems.map((item, idx) => {
              const graded = checkpointResult?.ok
                ? checkpointResult.items.find((entry) => entry.exerciseItemId === item.id)
                : undefined;

              if (item.content.kind === "single_choice") {
                const selected = responses[item.id]?.optionId ?? "";
                return (
                  <fieldset key={item.id} className="rounded-lg border bg-background p-4 space-y-3">
                    <legend className="px-1 text-sm font-medium">
                      {idx + 1}. {item.content.stem}
                    </legend>
                    <div className="space-y-2">
                      {item.content.options.map((option) => (
                        <label
                          key={option.id}
                          className="flex items-center gap-3 rounded-md border p-3 text-sm cursor-pointer hover:bg-muted/40"
                        >
                          <input
                            type="radio"
                            name={`cp-${item.id}`}
                            value={option.id}
                            checked={selected === option.id}
                            onChange={() =>
                              setResponses((prev) => ({ ...prev, [item.id]: { optionId: option.id } }))
                            }
                          />
                          <span>
                            <strong>{option.label}.</strong> {option.text}
                          </span>
                        </label>
                      ))}
                    </div>
                    {graded && graded.feedback.mode === "exact_option" && (
                      <p className="text-xs font-medium text-muted-foreground">
                        {graded.isCorrect
                          ? "Correct!"
                          : `Incorrect (Expected ${graded.feedback.correctOptionId})`}
                        {graded.feedback.explanation ? ` — ${graded.feedback.explanation}` : ""}
                      </p>
                    )}
                  </fieldset>
                );
              }

              if (item.content.kind === "short_text") {
                return (
                  <div key={item.id} className="rounded-lg border bg-background p-4 space-y-2">
                    <label className="block space-y-2 text-sm">
                      <span className="font-medium">
                        {idx + 1}. {item.content.stem}
                      </span>
                      <input
                        type="text"
                        value={responses[item.id]?.text ?? ""}
                        onChange={(event) =>
                          setResponses((prev) => ({ ...prev, [item.id]: { text: event.target.value } }))
                        }
                        placeholder={item.content.placeholder ?? "Type your answer..."}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      />
                    </label>
                    {graded && graded.feedback.mode === "normalized_text" && (
                      <p className="text-xs font-medium text-muted-foreground">
                        {graded.isCorrect
                          ? "Correct!"
                          : `Incorrect (Accepted: ${graded.feedback.acceptedAnswers.join(" / ")})`}
                        {graded.feedback.explanation ? ` — ${graded.feedback.explanation}` : ""}
                      </p>
                    )}
                  </div>
                );
              }

              return null;
            })}

            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" disabled={pending}>
                {pending ? "Checking…" : "Submit checkpoint"}
              </Button>
              <Link
                href={bankHref}
                className="text-sm font-medium text-primary underline underline-offset-4"
              >
                Open full Exercise bank ({payload.settings.linkedBankSlug ? "64 worksheet + 140 G01 items" : "practice"})
              </Link>
            </div>
          </form>

          {checkpointResult && !checkpointResult.ok && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {checkpointResult.error}
            </p>
          )}
          {checkpointResult && checkpointResult.ok && (
            <div role="status" className="rounded-lg bg-primary/10 p-4 text-sm space-y-1">
              <p className="font-semibold">
                Checkpoint saved: {checkpointResult.score} / {checkpointResult.maxScore}
              </p>
              <Link href={`/history/${checkpointResult.attemptId}`} className="text-primary underline">
                View latest result
              </Link>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
