"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  getOtherOptionOwner,
  type ReadingPart2Model,
} from "@/features/exercises/reading/presentation";
import {
  ReadingQuestionBanner,
  ReadingStepControls,
  ReadingYourAnswers,
} from "@/features/exercises/reading/ReadingSharedParts";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function PartTwoMatching({
  part,
  cursor,
  responses,
  disabled,
  hasNextPart,
  onCursorChange,
  onSelectOption,
  onClearOption,
  onNextPart,
}: {
  part: ReadingPart2Model;
  cursor: number;
  responses: Record<string, SavedTestResponse>;
  disabled: boolean;
  hasNextPart: boolean;
  onCursorChange: (nextCursor: number) => void;
  onSelectOption: (itemId: string, optionId: string) => void;
  onClearOption: (itemId: string) => void;
  onNextPart: () => void;
}) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const questionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const shouldFocusHeadingRef = useRef(false);

  const safeCursor = Math.max(0, Math.min(part.items.length - 1, cursor));
  const item = part.items[safeCursor]!;
  const selectedOptionId = responses[item.itemId]?.optionId?.trim() || undefined;
  const selectedBankOption = selectedOptionId
    ? part.bank.find((opt) => opt.id === selectedOptionId)
    : undefined;
  const legacyDuplicateOwner = selectedOptionId
    ? getOtherOptionOwner(selectedOptionId, item.itemId, part.items, responses)
    : null;

  useEffect(() => {
    if (!shouldFocusHeadingRef.current) return;
    shouldFocusHeadingRef.current = false;
    questionHeadingRef.current?.focus({ preventScroll: true });
  }, [safeCursor]);

  function moveCursor(next: number) {
    shouldFocusHeadingRef.current = true;
    onCursorChange(next);
  }

  const summaryItems = part.items.map((entry) => {
    const chosenId = responses[entry.itemId]?.optionId?.trim();
    const chosenOpt = chosenId ? part.bank.find((opt) => opt.id === chosenId) : undefined;
    return {
      itemId: entry.itemId,
      questionNumber: entry.questionNumber,
      summary: chosenOpt ? `${chosenOpt.label} · ${chosenOpt.title}` : null,
    };
  });
  const answeredCount = summaryItems.filter((entry) => entry.summary !== null).length;

  return (
    <div className="space-y-6">
      <ReadingQuestionBanner
        questionNumber={item.questionNumber}
        prompt={item.stem}
        headingRef={questionHeadingRef}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
        <p className="min-w-0 wrap-anywhere">
          {selectedBankOption ? (
            <>
              <span className="font-semibold text-primary">Selected {selectedBankOption.label}</span>
              {" · "}
              <span>{selectedBankOption.title}</span>
            </>
          ) : (
            <span className="text-muted-foreground">
              Choose one description from {part.bankHeading} below.
            </span>
          )}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11"
          disabled={disabled || !selectedOptionId}
          onClick={() => onClearOption(item.itemId)}
        >
          Clear answer
        </Button>
      </div>

      {legacyDuplicateOwner !== null && selectedBankOption && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          Option {selectedBankOption.label} is also saved in Question {legacyDuplicateOwner}. Clear or choose an available option to resolve the duplicate.
        </p>
      )}

      <section aria-label={part.bankHeading} className="space-y-3">
        <h4 className="text-base font-semibold text-foreground">{part.bankHeading}</h4>
        <div className="grid gap-2.5">
          {part.bank.map((option) => {
            const isSelected = selectedOptionId === option.id;
            const ownerQuestion = getOtherOptionOwner(option.id, item.itemId, part.items, responses);
            const isLockedByOther = ownerQuestion !== null && !isSelected;

            return (
              <button
                key={option.id}
                type="button"
                disabled={disabled || isLockedByOther}
                aria-pressed={isSelected}
                onClick={() => {
                  if (!isLockedByOther) {
                    onSelectOption(item.itemId, option.id);
                  }
                }}
                className={`flex min-h-11 w-full items-baseline justify-between gap-4 rounded-xl border px-4 py-3 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-primary ${
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : isLockedByOther
                      ? "cursor-default border-border bg-muted/60 text-muted-foreground opacity-75"
                      : "border-border bg-background text-foreground hover:border-primary"
                }`}
              >
                <span className="flex min-w-0 items-baseline gap-3">
                  <strong className="shrink-0 text-base font-bold">{option.label}</strong>
                  <span className="min-w-0 leading-relaxed wrap-anywhere">
                    {option.title !== `Option ${option.label}` ? (
                      <>
                        <strong className="font-semibold">{option.title}</strong>
                        {" — "}
                        {option.description}
                      </>
                    ) : (
                      option.fullText
                    )}
                  </span>
                </span>
                {isSelected && (
                  <span className="shrink-0 text-xs font-semibold uppercase tracking-wide">
                    Selected
                  </span>
                )}
                {isLockedByOther && (
                  <span className="shrink-0 rounded-md border border-border bg-background px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                    Used in Question {ownerQuestion}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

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
    </div>
  );
}
