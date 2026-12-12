"use client";

import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import type {
  ReadingPaperModel,
  ReadingPartModel,
} from "@/features/exercises/reading/presentation";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

function formatAnswerSummary(
  part: ReadingPartModel,
  itemId: string,
  response: SavedTestResponse | undefined,
): string | null {
  if (part.role === "open_cloze") {
    const text = response?.text?.trim();
    return text ? text : null;
  }
  const optionId = response?.optionId?.trim();
  if (!optionId) return null;

  if (part.role === "matching_people") {
    const opt = part.bank.find((entry) => entry.id === optionId);
    return opt ? `${opt.label} · ${opt.title}` : optionId;
  }
  if (part.role === "missing_sentences") {
    const opt = part.bank.find((entry) => entry.id === optionId);
    return opt ? opt.label : optionId;
  }
  if (part.role === "notices" || part.role === "comprehension") {
    const item = part.items.find((entry) => entry.itemId === itemId);
    const opt = item?.options.find((entry) => entry.id === optionId);
    return opt ? opt.label : optionId;
  }
  const item = part.items.find((entry) => entry.itemId === itemId);
  const opt = item?.options.find((entry) => entry.id === optionId);
  return opt ? `${opt.label} · ${opt.text}` : optionId;
}

export function ReadingFinalReview({
  model,
  partCounts,
  totalAnswered,
  totalUnanswered,
  responses,
  submitting,
  headingRef,
  onJumpToQuestion,
  onBackToPaper,
  onSubmit,
}: {
  model: ReadingPaperModel;
  partCounts: ReadonlyArray<{ answered: number; total: number }>;
  totalAnswered: number;
  totalUnanswered: number;
  responses: Record<string, SavedTestResponse>;
  submitting: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onJumpToQuestion: (partIndex: number, itemIndex: number, questionNumber: number) => void;
  onBackToPaper: () => void;
  onSubmit: () => void;
}) {
  return (
    <section
      aria-label="Final review"
      className="space-y-6 rounded-xl border border-border bg-card p-5 sm:p-6"
    >
      <div className="space-y-2">
        <span className="block text-xs font-bold uppercase tracking-wider text-primary">
          Final review
        </span>
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-semibold text-foreground outline-none"
        >
          Review your answers before submitting
        </h2>
        <p className="text-sm text-muted-foreground">
          Answered: <strong className="text-foreground">{totalAnswered}</strong> of{" "}
          {model.totalQuestions} · Unanswered:{" "}
          <strong className="text-foreground">{totalUnanswered}</strong>
        </p>
      </div>

      <div className="space-y-5">
        {model.parts.map((part, partIdx) => {
          const counts = partCounts[partIdx]!;
          return (
            <div
              key={part.partId}
              className="space-y-3 rounded-xl border border-border bg-background p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-foreground">{part.title}</h3>
                <span className="text-xs font-medium tabular-nums text-muted-foreground">
                  {counts.answered} / {counts.total} answered
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {part.items.map((item, itemIdx) => {
                  const summary = formatAnswerSummary(part, item.itemId, responses[item.itemId]);
                  return (
                    <button
                      key={item.itemId}
                      type="button"
                      onClick={() =>
                        onJumpToQuestion(partIdx, itemIdx, item.questionNumber)
                      }
                      className="flex min-h-11 w-full items-baseline justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2 text-left text-sm transition hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span className="min-w-0 wrap-anywhere">
                        <strong className="font-semibold">Q{item.questionNumber}</strong>
                        {" · "}
                        <span
                          className={summary ? "text-foreground" : "text-muted-foreground"}
                        >
                          {summary ?? "Unanswered"}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-medium text-primary">
                        Revisit
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={onBackToPaper}
        >
          ← Back to paper
        </Button>
        <Button
          type="button"
          className="min-h-11"
          disabled={submitting}
          onClick={onSubmit}
        >
          {submitting ? "Submitting…" : "Submit test"}
        </Button>
      </div>
    </section>
  );
}
