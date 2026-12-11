"use client";

import { useEffect, useRef, useState } from "react";
import type {
  NoticeStyle,
  ReadingNoticeCard,
  ReadingPart1Model,
} from "@/features/exercises/reading/presentation";
import {
  ReadingQuestionBanner,
  ReadingStepControls,
  ReadingYourAnswers,
} from "@/features/exercises/reading/ReadingSharedParts";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

function noticeCardClasses(style: NoticeStyle): string {
  switch (style) {
    case "email":
      return "rounded-xl border border-border bg-background shadow-xs";
    case "message":
      return "rounded-2xl border border-primary/25 bg-background shadow-xs";
    case "poster":
      return "rounded-xl border-2 border-primary/40 bg-background shadow-xs";
    case "sign":
      return "rounded-lg border-2 border-foreground/70 bg-background shadow-xs";
    default:
      return "rounded-xl border border-border bg-background shadow-xs";
  }
}

function NoticeCardView({ notice }: { notice: ReadingNoticeCard }) {
  const isPosterOrSign = notice.style === "poster" || notice.style === "sign";
  return (
    <article className={`overflow-hidden ${noticeCardClasses(notice.style)}`}>
      <div className="border-b border-border bg-muted/60 px-4 py-2.5">
        {notice.label && (
          <p className="text-xs font-bold uppercase tracking-wider text-primary">{notice.label}</p>
        )}
        {notice.heading && (
          <h4
            className={`mt-0.5 text-sm font-semibold text-foreground ${
              isPosterOrSign ? "uppercase tracking-wide" : ""
            }`}
          >
            {notice.heading}
          </h4>
        )}
      </div>
      <div className="px-4 py-4">
        <p className="whitespace-pre-wrap font-serif text-[17px] leading-relaxed text-foreground wrap-anywhere">
          {notice.body}
        </p>
      </div>
      {notice.footer && (
        <div className="border-t border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
          {notice.footer}
        </div>
      )}
    </article>
  );
}

export function PartOneNotices({
  part,
  cursor,
  responses,
  disabled,
  hasNextPart,
  onCursorChange,
  onSelectOption,
  onNextPart,
}: {
  part: ReadingPart1Model;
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
    <div className="space-y-6">
      <ReadingQuestionBanner
        questionNumber={item.questionNumber}
        prompt={item.stem}
        headingRef={questionHeadingRef}
      />

      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0 rounded-xl bg-muted/40 p-4 sm:p-5">
          <NoticeCardView notice={item.notice} />
        </div>

        <section aria-label={`Choices for Question ${item.questionNumber}`} className="min-w-0 space-y-3">
          <h4 className="text-sm font-semibold text-foreground">Choose your answer</h4>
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
                      : "border-border bg-background text-foreground hover:border-primary"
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
        </section>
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
    </div>
  );
}
