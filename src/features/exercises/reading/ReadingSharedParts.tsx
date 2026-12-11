"use client";

import type { RefObject } from "react";
import { Button } from "@/components/ui/button";

export type ReadingAnswerSummaryItem = {
  itemId: string;
  questionNumber: number;
  summary: string | null;
};

export function ReadingQuestionBanner({
  questionNumber,
  prompt,
  headingRef,
}: {
  questionNumber: number;
  prompt: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <section className="rounded-r-xl border-l-4 border-primary bg-muted/60 px-5 py-4">
      <span className="block text-xs font-bold uppercase tracking-wider text-primary">
        Question {questionNumber}
      </span>
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="mt-1 max-w-[56ch] text-lg font-semibold leading-snug text-foreground outline-none sm:text-xl"
      >
        {prompt}
      </h3>
    </section>
  );
}

export function ReadingYourAnswers({
  items,
  answeredCount,
  isOpen,
  onToggle,
  onJumpToIndex,
}: {
  items: ReadingAnswerSummaryItem[];
  answeredCount: number;
  isOpen: boolean;
  onToggle: (open: boolean) => void;
  onJumpToIndex: (index: number) => void;
}) {
  return (
    <details
      open={isOpen}
      onToggle={(event) => onToggle(event.currentTarget.open)}
      className="border-t border-border pt-4"
    >
      <summary className="cursor-pointer py-1 text-sm font-semibold text-primary hover:underline">
        Your answers · {answeredCount} of {items.length}
      </summary>
      <div className="mt-3 grid gap-1.5">
        {items.map((item, idx) => (
          <button
            key={item.itemId}
            type="button"
            onClick={() => onJumpToIndex(idx)}
            className="flex min-h-11 w-full items-baseline justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-2 text-left text-sm transition hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span className="min-w-0 wrap-anywhere">
              <strong className="font-semibold">Question {item.questionNumber}</strong>
              {" · "}
              <span className={item.summary ? "text-foreground" : "text-muted-foreground"}>
                {item.summary ?? "Unanswered"}
              </span>
            </span>
            <span className="shrink-0 text-xs font-medium text-primary">Edit</span>
          </button>
        ))}
      </div>
    </details>
  );
}

export function ReadingStepControls({
  canGoPrevious,
  isLastQuestion,
  hasNextPart,
  onPrevious,
  onNext,
}: {
  canGoPrevious: boolean;
  isLastQuestion: boolean;
  hasNextPart: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={!canGoPrevious}
        onClick={onPrevious}
      >
        Previous question
      </Button>
      <Button type="button" className="min-h-11" onClick={onNext}>
        {isLastQuestion ? (hasNextPart ? "Next part →" : "Review answers →") : "Next question →"}
      </Button>
    </div>
  );
}

export function ReadingPartStepFooter({
  hasPreviousPart,
  hasNextPart,
  onPreviousPart,
  onNextPart,
}: {
  hasPreviousPart: boolean;
  hasNextPart: boolean;
  onPreviousPart: () => void;
  onNextPart: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={!hasPreviousPart}
        onClick={onPreviousPart}
      >
        ← Previous part
      </Button>
      <Button type="button" className="min-h-11" onClick={onNextPart}>
        {hasNextPart ? "Next part →" : "Review answers →"}
      </Button>
    </div>
  );
}
