"use client";

import { useEffect, useRef } from "react";
import {
  ListeningBookmarkButton,
  ListeningChoiceList,
} from "@/features/exercises/listening/ListeningSharedParts";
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
                  <ListeningBookmarkButton
                    questionNumber={question.questionNumber}
                    bookmarked={bookmarked}
                    disabled={disabled}
                    onToggle={() => onToggleBookmark(question.itemId)}
                  />
                )}
              </div>
            </div>

            <ListeningChoiceList
              itemId={question.itemId}
              questionNumber={question.questionNumber}
              stem={question.stem}
              options={question.options}
              selectedOptionId={selectedOptionId}
              disabled={disabled}
              onFocusItem={() => onFocusItem(question.itemId)}
              onSelect={(response) => onSelect(question.itemId, response)}
            />
          </div>
        );
      })}
    </div>
  );
}
