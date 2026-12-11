"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  getOtherOptionOwner,
  type ReadingPart4Model,
} from "@/features/exercises/reading/presentation";
import { ReadingPartStepFooter } from "@/features/exercises/reading/ReadingSharedParts";
import { focusElementIntoView } from "@/features/exercises/reading/useReadingQuestionCursor";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function PartFourGappedText({
  part,
  activeGap,
  focusTarget = null,
  responses,
  disabled,
  hasPreviousPart,
  hasNextPart,
  onSelectGap,
  onSelectOption,
  onClearOption,
  onPreviousPart,
  onNextPart,
}: {
  part: ReadingPart4Model;
  activeGap: number;
  focusTarget?: { questionNumber: number; seq: number } | null;
  responses: Record<string, SavedTestResponse>;
  disabled: boolean;
  hasPreviousPart: boolean;
  hasNextPart: boolean;
  onSelectGap: (questionNumber: number) => void;
  onSelectOption: (itemId: string, optionId: string) => void;
  onClearOption: (itemId: string) => void;
  onPreviousPart: () => void;
  onNextPart: () => void;
}) {
  const gapButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const lastSeqRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusTarget || focusTarget.seq === lastSeqRef.current) return;
    lastSeqRef.current = focusTarget.seq;
    focusElementIntoView(gapButtonRefs.current[focusTarget.questionNumber] ?? null);
  }, [focusTarget]);

  const activeItem =
    part.items.find((item) => item.questionNumber === activeGap) ?? part.items[0]!;
  const activeOptionId = responses[activeItem.itemId]?.optionId?.trim() || undefined;
  const activeOption = activeOptionId
    ? part.bank.find((opt) => opt.id === activeOptionId)
    : undefined;
  const legacyDuplicateOwner = activeOptionId
    ? getOtherOptionOwner(activeOptionId, activeItem.itemId, part.items, responses)
    : null;

  return (
    <div className="space-y-6">
      <article
        id="part-4-passage"
        className="rounded-xl border border-border bg-muted/40 p-5 sm:p-7"
      >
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
                const isSelectedGap = segment.questionNumber === activeItem.questionNumber;
                const chosenId = responses[segment.itemId]?.optionId?.trim();
                const chosenOpt = chosenId ? part.bank.find((opt) => opt.id === chosenId) : undefined;
                return (
                  <button
                    key={segment.itemId}
                    ref={(el) => {
                      gapButtonRefs.current[segment.questionNumber] = el;
                    }}
                    type="button"
                    aria-label={`Gap ${segment.questionNumber}`}
                    aria-pressed={isSelectedGap}
                    onClick={() => onSelectGap(segment.questionNumber)}
                    className={`mx-1 inline-flex min-h-9 items-center rounded-lg border px-2.5 py-0.5 font-sans text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-primary ${
                      isSelectedGap
                        ? "border-primary bg-primary text-primary-foreground"
                        : chosenOpt
                          ? "border-primary/50 bg-primary/10 text-primary hover:border-primary"
                          : "border-border bg-background text-foreground hover:border-primary"
                    }`}
                  >
                    {segment.questionNumber} · {chosenOpt ? chosenOpt.label : "____"}
                  </button>
                );
              })}
            </p>
          ))}
        </div>
      </article>

      <section
        id="part-4-bank"
        aria-label={`Sentence bank for gap ${activeItem.questionNumber}`}
        className="space-y-4 border-t border-border pt-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-foreground">
            Choose a sentence for gap {activeItem.questionNumber}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => {
                focusElementIntoView(gapButtonRefs.current[activeItem.questionNumber] ?? null);
              }}
            >
              Back to passage ↑
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              disabled={disabled || !activeOptionId}
              onClick={() => onClearOption(activeItem.itemId)}
            >
              Clear gap
            </Button>
          </div>
        </div>

        {legacyDuplicateOwner !== null && activeOption && (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
            Sentence {activeOption.label} is also saved in Gap {legacyDuplicateOwner}. Clear or choose another sentence to resolve the duplicate.
          </p>
        )}

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {part.bank.map((option) => {
            const isSelected = activeOptionId === option.id;
            const ownerGap = getOtherOptionOwner(option.id, activeItem.itemId, part.items, responses);
            const isLockedByOther = ownerGap !== null && !isSelected;

            return (
              <button
                key={option.id}
                type="button"
                disabled={disabled || isLockedByOther}
                aria-pressed={isSelected}
                onClick={() => {
                  if (!isLockedByOther) {
                    onSelectOption(activeItem.itemId, option.id);
                  }
                }}
                className={`flex min-h-11 w-full items-baseline justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-primary ${
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : isLockedByOther
                      ? "cursor-default border-border bg-muted/60 text-muted-foreground opacity-75"
                      : "border-border bg-background text-foreground hover:border-primary"
                }`}
              >
                <span className="flex min-w-0 items-baseline gap-2.5">
                  <strong className="shrink-0 text-base font-bold">{option.label}</strong>
                  <span className="min-w-0 leading-relaxed wrap-anywhere">{option.fullText}</span>
                </span>
                {isSelected && (
                  <span className="shrink-0 text-xs font-semibold uppercase tracking-wide">
                    Selected
                  </span>
                )}
                {isLockedByOther && (
                  <span className="shrink-0 rounded-md border border-border bg-background px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                    Used in {ownerGap}
                  </span>
                )}
              </button>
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
