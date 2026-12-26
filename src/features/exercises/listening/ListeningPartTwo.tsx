"use client";

import {
  ListeningBookmarkButton,
  ListeningChoiceList,
} from "@/features/exercises/listening/ListeningSharedParts";
import type { ListeningChoiceQuestion } from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function ListeningPartTwo({
  question,
  selectedOptionId,
  bookmarked,
  disabled,
  onSelect,
  onToggleBookmark,
}: {
  question: ListeningChoiceQuestion;
  selectedOptionId: string;
  bookmarked: boolean;
  disabled: boolean;
  onSelect: (response: SavedTestResponse) => void;
  onToggleBookmark: () => void;
}) {
  return (
    <div className="max-w-[1220px] space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span
            className="inline-flex h-[27px] min-w-[29px] shrink-0 items-center justify-center border border-[#418EC8] bg-white px-1.5 text-sm font-bold text-[#1A1A1A]"
            aria-hidden="true"
          >
            {question.questionNumber}
          </span>
          <h2 className="whitespace-pre-line text-base font-bold leading-6 text-[#1A1A1A]">
            <span className="sr-only">Question {question.questionNumber}. </span>
            {question.stem}
          </h2>
        </div>
        <ListeningBookmarkButton
          questionNumber={question.questionNumber}
          bookmarked={bookmarked}
          disabled={disabled}
          onToggle={onToggleBookmark}
        />
      </div>

      <ListeningChoiceList
        itemId={question.itemId}
        questionNumber={question.questionNumber}
        stem={question.stem}
        options={question.options}
        selectedOptionId={selectedOptionId}
        disabled={disabled}
        onSelect={onSelect}
      />
    </div>
  );
}
