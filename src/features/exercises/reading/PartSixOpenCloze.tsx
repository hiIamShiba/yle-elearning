"use client";

import { useEffect, useRef } from "react";
import {
  hasMultiWordEntry,
  type ReadingPart6Model,
} from "@/features/exercises/reading/presentation";
import { focusElementIntoView } from "@/features/exercises/reading/useReadingQuestionCursor";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function PartSixOpenCloze({
  part,
  focusTarget = null,
  responses,
  disabled,
  onTextChange,
}: {
  part: ReadingPart6Model;
  focusTarget?: { questionNumber: number; seq: number } | null;
  responses: Record<string, SavedTestResponse>;
  disabled: boolean;
  onTextChange: (itemId: string, text: string) => void;
}) {
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const lastSeqRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusTarget || focusTarget.seq === lastSeqRef.current) return;
    lastSeqRef.current = focusTarget.seq;
    focusElementIntoView(inputRefs.current[focusTarget.questionNumber] ?? null);
  }, [focusTarget]);

  const multiWordGaps = part.items.filter((item) =>
    hasMultiWordEntry(responses[item.itemId]?.text ?? ""),
  );

  return (
    <div data-testid="part-6-body" className="space-y-4">
      <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-foreground">
        <p className="font-medium">
          Write <strong className="font-bold">ONE word</strong> directly into each numbered gap.
        </p>
        {multiWordGaps.length > 0 && (
          <p
            id="part-6-word-warning"
            role="alert"
            className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 font-medium text-destructive"
          >
            {multiWordGaps
              .map((item) => `Gap ${item.questionNumber}: enter one word only.`)
              .join(" ")}
          </p>
        )}
      </div>

      {/* The passage must remain the last element of the Part 6 exercise body. */}
      <article className="rounded-xl border border-border bg-muted/40 p-5 sm:p-7">
        <h3 className="font-serif text-xl font-semibold text-foreground sm:text-2xl">
          {part.passageTitle}
        </h3>
        <div className="mt-4 max-w-[70ch] space-y-4 font-serif text-[17px] leading-9 text-foreground">
          {part.paragraphs.map((segments, pIdx) => (
            <p key={pIdx} className="whitespace-pre-wrap wrap-anywhere">
              {segments.map((segment, sIdx) => {
                if (segment.kind === "text") {
                  return <span key={sIdx}>{segment.text}</span>;
                }
                const value = responses[segment.itemId]?.text ?? "";
                const isMultiWord = hasMultiWordEntry(value);
                return (
                  <label
                    key={segment.itemId}
                    className="mx-1 inline-flex items-baseline gap-1 whitespace-nowrap align-baseline"
                  >
                    <sup className="font-sans text-xs font-bold text-primary">
                      {segment.questionNumber}
                    </sup>
                    <input
                      ref={(el) => {
                        inputRefs.current[segment.questionNumber] = el;
                      }}
                      type="text"
                      value={value}
                      disabled={disabled}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={48}
                      aria-label={`Word for gap ${segment.questionNumber}`}
                      aria-invalid={isMultiWord || undefined}
                      aria-describedby={isMultiWord ? "part-6-word-warning" : undefined}
                      onChange={(event) => onTextChange(segment.itemId, event.target.value)}
                      className={`min-h-11 w-[10ch] max-w-full rounded-none border-0 border-b-2 bg-background px-2 py-1 font-sans text-base text-foreground focus:outline-none ${
                        isMultiWord
                          ? "border-destructive focus:border-destructive"
                          : "border-input focus:border-primary"
                      }`}
                    />
                  </label>
                );
              })}
            </p>
          ))}
        </div>
      </article>
    </div>
  );
}
