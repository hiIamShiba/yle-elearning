"use client";

import { useRef } from "react";
import type { ReadingPart5Model } from "@/features/exercises/reading/presentation";
import { ReadingPartStepFooter } from "@/features/exercises/reading/ReadingSharedParts";
import {
  focusElementIntoView,
  useReadingFocusTarget,
} from "@/features/exercises/reading/useReadingQuestionCursor";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function PartFiveMcCloze({
  part,
  focusTarget = null,
  responses,
  disabled,
  hasPreviousPart,
  hasNextPart,
  onSelectOption,
  onPreviousPart,
  onNextPart,
}: {
  part: ReadingPart5Model;
  focusTarget?: { questionNumber: number; seq: number } | null;
  responses: Record<string, SavedTestResponse>;
  disabled: boolean;
  hasPreviousPart: boolean;
  hasNextPart: boolean;
  onSelectOption: (itemId: string, optionId: string) => void;
  onPreviousPart: () => void;
  onNextPart: () => void;
}) {
  const firstChoiceRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  useReadingFocusTarget(focusTarget, firstChoiceRefs);

  return (
    <div className="space-y-6">
      <article className="rounded-xl border border-border bg-muted/40 p-5 sm:p-7">
        <h3 className="font-serif text-xl font-semibold text-foreground sm:text-2xl">
          {part.passageTitle}
        </h3>
        <div className="mt-4 max-w-[70ch] space-y-4 font-serif text-[17px] leading-8 text-foreground">
          {part.paragraphs.map((segments, pIdx) => (
            <p key={pIdx} className="whitespace-pre-wrap wrap-anywhere">
              {segments.map((segment, sIdx) => {
                if (segment.kind === "text") {
                  return <span key={sIdx}>{segment.text}</span>;
                }
                const matchingItem = part.items.find(
                  (item) => item.questionNumber === segment.questionNumber,
                );
                const chosenId = responses[segment.itemId]?.optionId?.trim();
                const chosenOpt = matchingItem?.options.find((opt) => opt.id === chosenId);
                return (
                  <button
                    key={segment.itemId}
                    type="button"
                    aria-label={`Gap ${segment.questionNumber}`}
                    onClick={() => {
                      focusElementIntoView(firstChoiceRefs.current[segment.questionNumber] ?? null);
                    }}
                    className={`mx-1 inline-flex min-h-9 items-center rounded-lg border px-2.5 py-0.5 font-sans text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-primary ${
                      chosenOpt
                        ? "border-primary/60 bg-primary/10 text-primary hover:border-primary"
                        : "border-border bg-background text-foreground hover:border-primary"
                    }`}
                  >
                    {segment.questionNumber} · {chosenOpt ? chosenOpt.text : "____"}
                  </button>
                );
              })}
            </p>
          ))}
        </div>
      </article>

      <section aria-label="Choose one word for each gap" className="border-t border-border pt-5">
        <h3 className="mb-3 text-lg font-semibold text-foreground">
          Choose one word for each gap
        </h3>
        <div className="divide-y divide-border">
          {part.items.map((item) => {
            const labelId = `part5-label-${item.questionNumber}`;
            const selectedOptionId = responses[item.itemId]?.optionId?.trim();
            return (
              <div
                key={item.itemId}
                role="radiogroup"
                aria-labelledby={labelId}
                className="grid grid-cols-1 items-baseline gap-3 py-4 md:grid-cols-[7.5rem_minmax(0,1fr)] md:gap-5"
              >
                <strong id={labelId} className="text-base font-semibold text-foreground">
                  Question {item.questionNumber}
                </strong>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-5">
                  {item.options.map((option, optIdx) => {
                    const isChecked = selectedOptionId === option.id;
                    return (
                      <button
                        key={option.id}
                        ref={
                          optIdx === 0
                            ? (el) => {
                                firstChoiceRefs.current[item.questionNumber] = el;
                              }
                            : undefined
                        }
                        type="button"
                        role="radio"
                        aria-checked={isChecked}
                        disabled={disabled}
                        onClick={() => onSelectOption(item.itemId, option.id)}
                        className={`flex min-h-11 w-full items-baseline gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-primary wrap-anywhere ${
                          isChecked
                            ? "border-primary bg-primary text-primary-foreground shadow-xs"
                            : "border-transparent bg-background text-foreground hover:border-primary"
                        }`}
                      >
                        <b className="shrink-0 font-sans text-lg font-bold leading-snug">
                          {option.label}
                        </b>
                        <span className="min-w-0 font-serif text-lg leading-snug">
                          {option.text}
                        </span>
                        {isChecked && (
                          <span
                            aria-hidden="true"
                            className="ml-auto shrink-0 font-sans text-base font-bold leading-snug"
                          >
                            ✓
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <ReadingPartStepFooter
        hasPreviousPart={hasPreviousPart}
        hasNextPart={hasNextPart}
        onPreviousPart={onPreviousPart}
        onNextPart={onNextPart}
      />
    </div>
  );
}
