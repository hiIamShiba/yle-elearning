"use client";

import { PendingLink as Link } from "@/components/pending-link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { InlineItalicText } from "@/features/exercises/grammar/InlineItalicText";
import {
  finalizeStructuredAttemptAction,
  saveStructuredSectionAction,
  type SubmitStructuredResult,
} from "@/features/exercises/structured/actions";

export type StructuredDraftState =
  | { status: "none" }
  | {
      status: "active";
      attemptId: string;
      exerciseVersion: number;
      savedPartIds: string[];
      remainingPartIds: string[];
      answers: Array<{ exerciseItemId: string; response: { optionId?: string; text?: string } }>;
    };

export function GrammarBankWorkspace({
  payload,
  linkedLessonId,
  initialDraft = { status: "none" },
  assignmentId = null,
  previousReviewAttemptId = null,
}: {
  payload: StructuredExercisePayload;
  linkedLessonId: string | null;
  initialDraft?: StructuredDraftState;
  assignmentId?: string | null;
  previousReviewAttemptId?: string | null;
}) {
  const gradableParts = payload.parts.filter((part) =>
    payload.items.some(
      (item) =>
        item.partId === part.id &&
        (item.itemKind === "question" || item.itemKind === "self_check"),
    ),
  );

  const [activePartId, setActivePartId] = useState(payload.parts[0]?.id ?? "");
  const [responses, setResponses] = useState<Record<string, string>>(() => {
    if (initialDraft.status !== "active") return {};
    const initial: Record<string, string> = {};
    for (const entry of initialDraft.answers) {
      if (typeof entry.response.text === "string") {
        initial[entry.exerciseItemId] = entry.response.text;
      }
    }
    return initial;
  });
  const [attemptId, setAttemptId] = useState<string | null>(
    initialDraft.status === "active" ? initialDraft.attemptId : null,
  );
  const [savedPartIds, setSavedPartIds] = useState<string[]>(
    initialDraft.status === "active" ? initialDraft.savedPartIds : [],
  );
  const [remainingPartIds, setRemainingPartIds] = useState<string[]>(
    initialDraft.status === "active"
      ? initialDraft.remainingPartIds
      : gradableParts.map((part) => part.id),
  );
  const [sectionNotice, setSectionNotice] = useState<string | null>(null);
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [finalResult, setFinalResult] = useState<SubmitStructuredResult | null>(null);
  const [pending, startTransition] = useTransition();

  const activePart = payload.parts.find((part) => part.id === activePartId) ?? payload.parts[0];
  const partItems = activePart
    ? payload.items.filter((item) => item.partId === activePart.id)
    : [];

  const allSectionsSaved = gradableParts.length > 0 && remainingPartIds.length === 0 && Boolean(attemptId);
  const remainingParts = gradableParts.filter((part) => remainingPartIds.includes(part.id));

  function handleSaveSection(event: React.FormEvent) {
    event.preventDefault();
    if (!activePart) return;
    setSectionNotice(null);
    setSectionError(null);

    if (partItems.some((item) => !(responses[item.id] ?? "").trim())) {
      setSectionError("Answer every item in this section before saving.");
      return;
    }

    startTransition(async () => {
      const saved = await saveStructuredSectionAction({
        exerciseId: payload.exerciseId,
        assignmentId,
        partId: activePart.id,
        responses: partItems.map((item) => ({
          exerciseItemId: item.id,
          text: responses[item.id] ?? "",
        })),
      });

      if (!saved.ok) {
        setSectionError(saved.error);
        return;
      }

      setAttemptId(saved.attemptId);
      setSavedPartIds(saved.savedPartIds);
      setRemainingPartIds(saved.remainingPartIds);
      setSectionNotice(
        saved.allSectionsSaved
          ? "All sections saved. Submit the exercise below to unlock your review."
          : `Section saved. ${saved.remainingPartIds.length} section(s) remaining before review unlocks.`,
      );
    });
  }

  function handleFinalizeAll() {
    if (!attemptId) return;
    setSectionError(null);
    setSectionNotice(null);
    startTransition(async () => {
      const finalized = await finalizeStructuredAttemptAction({
        attemptId,
        exerciseId: payload.exerciseId,
        assignmentId,
      });
      setFinalResult(finalized);
    });
  }

  function handleStartRetry() {
    setFinalResult(null);
    setAttemptId(null);
    setResponses({});
    setSavedPartIds([]);
    setRemainingPartIds(gradableParts.map((part) => part.id));
    setSectionNotice(null);
    setSectionError(null);
  }

  const unlockedResult = finalResult && finalResult.ok ? finalResult : null;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="space-y-3">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
          <div className="flex flex-wrap items-center gap-3">
            {previousReviewAttemptId && !unlockedResult && (
              <Link
                href={`/history/${previousReviewAttemptId}`}
                className="text-sm font-medium text-primary underline underline-offset-4"
              >
                View latest result
              </Link>
            )}
            {linkedLessonId && (
              <Link
                href={`/learn/exercises/${linkedLessonId}`}
                className="inline-flex min-h-10 items-center rounded-xl border bg-card px-4 py-2 text-sm font-medium text-primary hover:bg-muted/50"
              >
                Review Learn theory
              </Link>
            )}
          </div>
        </div>
        {payload.instructions && <p className="text-sm text-muted-foreground">{payload.instructions}</p>}
      </header>

      <div className="rounded-xl border bg-card p-4 space-y-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-medium">
            Progress: {savedPartIds.length} of {gradableParts.length} sections saved
          </p>
          {allSectionsSaved && !unlockedResult && (
            <Button type="button" disabled={pending} onClick={handleFinalizeAll}>
              {pending ? "Finalizing…" : "Finalize & unlock review"}
            </Button>
          )}
        </div>
        {!unlockedResult && remainingParts.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Remaining sections to unlock answer review:{" "}
            {remainingParts.map((part) => part.title.replace(/^G01\s+/, "")).join(", ")}
          </p>
        )}
      </div>

      <nav aria-label="Grammar sections" className="flex flex-wrap gap-2">
        {payload.parts.map((part) => {
          const count = payload.items.filter((item) => item.partId === part.id).length;
          const isActive = part.id === activePart?.id;
          const isSaved = savedPartIds.includes(part.id);
          return (
            <Button
              key={part.id}
              type="button"
              size="sm"
              variant={isActive ? "default" : "outline"}
              onClick={() => setActivePartId(part.id)}
            >
              {part.title.replace(/^G01\s+/, "")} ({count}){isSaved ? " ✓" : ""}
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
                {activePart.metadata.autoGraded === false
                  ? "Self-check (model answers after full completion)"
                  : "Auto-graded"}
              </span>
            </div>
            {activePart.instructions && (
              <p className="text-sm text-muted-foreground">{activePart.instructions}</p>
            )}
          </div>

          <form onSubmit={handleSaveSection} className="space-y-4">
            {partItems.map((item, idx) => {
              const graded = unlockedResult
                ? unlockedResult.items.find((entry) => entry.exerciseItemId === item.id)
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
                      disabled={Boolean(unlockedResult)}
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
                    </div>
                  )}
                </article>
              );
            })}

            {!unlockedResult && (
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving…" : "Save section"}
                </Button>
                {allSectionsSaved && (
                  <Button type="button" variant="outline" disabled={pending} onClick={handleFinalizeAll}>
                    Finalize & unlock review
                  </Button>
                )}
              </div>
            )}
          </form>

          {sectionError && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {sectionError}
            </p>
          )}
          {sectionNotice && !unlockedResult && (
            <p role="status" className="rounded-lg bg-primary/10 p-3 text-sm">
              {sectionNotice}
            </p>
          )}
          {finalResult && !finalResult.ok && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {finalResult.error}
            </p>
          )}
          {unlockedResult && (
            <div role="status" className="rounded-lg bg-primary/10 p-4 text-sm space-y-3">
              <p className="font-semibold">
                Exercise completed: {unlockedResult.score} / {unlockedResult.maxScore}
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <Link href={`/history/${unlockedResult.attemptId}`} className="text-primary underline">
                  View latest result
                </Link>
                <Button type="button" variant="outline" size="sm" onClick={handleStartRetry}>
                  Practice again
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
