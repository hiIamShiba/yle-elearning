"use client";

import { useEffect, useRef } from "react";
import type { ListeningChoiceQuestion } from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function ListeningPartFour({
  questions,
  currentItemId,
  bookmarkedItemIds,
  responses,
  disabled,
  scrollRequestSeq,
  onSelect,
  onFocusItem,
  onToggleBookmark,
}: {
  questions: readonly ListeningChoiceQuestion[];
  currentItemId: string;
  bookmarkedItemIds: readonly string[];
  responses: Readonly<Record<string, SavedTestResponse>>;
  disabled: boolean;
  scrollRequestSeq: number;
  onSelect: (itemId: string, response: SavedTestResponse) => void;
  onFocusItem: (itemId: string) => void;
  onToggleBookmark: (itemId: string) => void;
}) {
  const groupRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const bookmarkSet = new Set(bookmarkedItemIds);

  useEffect(() => {
    if (scrollRequestSeq === 0) return;
    const node = groupRefs.current.get(currentItemId);
    if (!node) return;
    node.scrollIntoView?.({ block: "nearest" });
  }, [currentItemId, scrollRequestSeq]);

  return (
    <div className="max-w-[1220px] space-y-8 pb-6">
      {questions.map((question) => {
        const isCurrent = question.itemId === currentItemId;
        const selectedOptionId = responses[question.itemId]?.optionId ?? "";
        const bookmarked = bookmarkSet.has(question.itemId);

        return (
          <div
            key={question.itemId}
            ref={(node) => {
              if (node) groupRefs.current.set(question.itemId, node);
              else groupRefs.current.delete(question.itemId);
            }}
            data-testid={`part4-group-${question.questionNumber}`}
            className="scroll-mt-6 scroll-mb-40 space-y-3"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span
                  className={`inline-flex h-[27px] min-w-[29px] shrink-0 items-center justify-center px-1.5 text-sm font-bold text-[#1A1A1A] ${
                    isCurrent ? "border border-[#418EC8] bg-white" : ""
                  }`}
                  aria-hidden="true"
                >
                  {question.questionNumber}
                </span>
                <h3 className="text-base font-bold leading-6 text-[#1A1A1A]">
                  <span className="sr-only">Question {question.questionNumber}. </span>
                  {question.stem}
                </h3>
              </div>

              <div className="flex w-10 shrink-0 justify-end">
                {isCurrent && (
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={bookmarked}
                    aria-label={
                      bookmarked
                        ? `Remove bookmark for question ${question.questionNumber}`
                        : `Bookmark question ${question.questionNumber}`
                    }
                    onClick={() => onToggleBookmark(question.itemId)}
                    className={`inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded border px-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007E86] ${
                      bookmarked
                        ? "border-[#B45309] bg-[#FEF3C7] text-[#92400E]"
                        : "border-transparent text-[#666666] hover:border-[#D5D5D5] hover:bg-white"
                    }`}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill={bookmarked ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" />
                    </svg>
                  </button>
                )}
              </div>
            </div>

            <fieldset
              disabled={disabled}
              className="max-w-[1154px] overflow-hidden rounded-sm border border-[#D5D5D5] bg-white"
            >
              <legend className="sr-only">
                Question {question.questionNumber}: {question.stem}
              </legend>
              {question.options.map((option, idx) => {
                const isSelected = selectedOptionId === option.id;
                return (
                  <label
                    key={option.id}
                    className={`flex min-h-[44px] w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-[15px] leading-5 text-[#1A1A1A] transition-colors focus-within:bg-[#F0F9FA] ${
                      idx > 0 ? "border-t border-[#E6E6E6]" : ""
                    } ${isSelected ? "bg-[#F0F9FA]" : "hover:bg-[#F7FAFA]"} ${
                      disabled ? "cursor-not-allowed opacity-70" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name={`listening-q-${question.itemId}`}
                      value={option.id}
                      checked={isSelected}
                      disabled={disabled}
                      onFocus={() => onFocusItem(question.itemId)}
                      onChange={() => {
                        onFocusItem(question.itemId);
                        onSelect(question.itemId, { optionId: option.id });
                      }}
                      className="size-4 shrink-0 accent-[#007E86]"
                    />
                    <span className="min-w-0 whitespace-pre-wrap">{option.text}</span>
                  </label>
                );
              })}
            </fieldset>
          </div>
        );
      })}
    </div>
  );
}
