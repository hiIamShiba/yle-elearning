"use client";

import { useEffect, useRef, useState } from "react";
import type { ReadingPart3Model } from "@/features/exercises/reading/presentation";
import {
  ReadingStepControls,
  ReadingYourAnswers,
} from "@/features/exercises/reading/ReadingSharedParts";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function PartThreeComprehension({
  part,
  cursor,
  responses,
  disabled,
  hasNextPart,
  onCursorChange,
  onSelectOption,
  onNextPart,
}: {
  part: ReadingPart3Model;
  cursor: number;
  responses: Record<string, SavedTestResponse>;
  disabled: boolean;
  hasNextPart: boolean;
  onCursorChange: (nextCursor: number) => void;
  onSelectOption: (itemId: string, optionId: string) => void;
  onNextPart: () => void;
}) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const questionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const shouldFocusHeadingRef = useRef(false);

  const safeCursor = Math.max(0, Math.min(part.items.length - 1, cursor));
  const item = part.items[safeCursor]!;
  const selectedOptionId = responses[item.itemId]?.optionId;

  useEffect(() => {
    if (!shouldFocusHeadingRef.current) return;
    shouldFocusHeadingRef.current = false;
    // preserve the reader's scroll position in the article across question changes
    questionHeadingRef.current?.focus({ preventScroll: true });
  }, [safeCursor]);

  function moveCursor(next: number) {
    shouldFocusHeadingRef.current = true;
    onCursorChange(next);
  }

  const summaryItems = part.items.map((entry) => {
    const chosenId = responses[entry.itemId]?.optionId;
    const chosenOpt = entry.options.find((opt) => opt.id === chosenId);
    return {
      itemId: entry.itemId,
      questionNumber: entry.questionNumber,
      summary: chosenOpt ? `${chosenOpt.label} · ${chosenOpt.text}` : null,
    };
  });
  const answeredCount = summaryItems.filter((entry) => entry.summary !== null).length;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-3">
        <div className="flex justify-end lg:hidden">
          <a
            href="#part-3-question"
            className="inline-flex min-h-11 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium text-primary hover:border-primary"
          >
            Jump to question ↓
          </a>
        </div>

        <article
          id="part-3-article"
          className="rounded-xl border border-border bg-muted/40 p-5 sm:p-7"
        >
          <span className="block text-xs font-bold uppercase tracking-wider text-primary">
            Article
          </span>
          <h3 className="mt-1 font-serif text-xl font-semibold text-foreground sm:text-2xl">
            {part.passageTitle}
          </h3>
          <div className="mt-4 max-w-[70ch] space-y-4 font-serif text-[17px] leading-8 text-foreground">
            {part.paragraphs.map((paragraph, idx) => (
              <p key={idx} className="whitespace-pre-wrap wrap-anywhere">
                {paragraph}
              </p>
            ))}
          </div>
        </article>
      </div>

      <section
        id="part-3-question"
        aria-label={`Question ${item.questionNumber}`}
        className="min-w-0 space-y-5 rounded-xl border border-border bg-background p-4 sm:p-5 lg:sticky lg:top-4"
      >
        <div className="flex justify-end lg:hidden">
          <a
            href="#part-3-article"
            className="inline-flex min-h-11 items-center rounded-lg border border-border bg-muted/40 px-3 text-sm font-medium text-primary hover:border-primary"
          >
            Back to article ↑
          </a>
        </div>

        <div>
          <span className="block text-xs font-bold uppercase tracking-wider text-primary">
            Question {item.questionNumber}
          </span>
          <h3
            ref={questionHeadingRef}
            tabIndex={-1}
            className="mt-1 text-lg font-semibold leading-snug text-foreground outline-none"
          >
            {item.stem}
          </h3>
        </div>

        <div className="grid gap-2.5">
          {item.options.map((option) => {
            const isSelected = selectedOptionId === option.id;
            return (
              <button
                key={option.id}
                type="button"
                disabled={disabled}
                aria-pressed={isSelected}
                onClick={() => onSelectOption(item.itemId, option.id)}
                className={`flex min-h-11 w-full items-baseline justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-primary ${
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-border bg-card text-foreground hover:border-primary"
                }`}
              >
                <span className="flex min-w-0 items-baseline gap-3">
                  <strong className="shrink-0 text-base font-bold">{option.label}</strong>
                  <span className="min-w-0 leading-relaxed wrap-anywhere">{option.text}</span>
                </span>
                {isSelected && (
                  <span className="shrink-0 text-xs font-semibold uppercase tracking-wide">
                    Selected
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <ReadingYourAnswers
          items={summaryItems}
          answeredCount={answeredCount}
          isOpen={reviewOpen}
          onToggle={setReviewOpen}
          onJumpToIndex={(idx) => moveCursor(idx)}
        />

        <ReadingStepControls
          canGoPrevious={safeCursor > 0}
          isLastQuestion={safeCursor === part.items.length - 1}
          hasNextPart={hasNextPart}
          onPrevious={() => moveCursor(safeCursor - 1)}
          onNext={() => {
            if (safeCursor + 1 < part.items.length) {
              moveCursor(safeCursor + 1);
            } else {
              setReviewOpen(false);
              onNextPart();
            }
          }}
        />
      </section>
    </div>
  );
}
