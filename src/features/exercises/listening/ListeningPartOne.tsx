"use client";

import { useState } from "react";
import type { ListeningPictureQuestion } from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

type RenewImageUrlFn = (
  mediaAssetId: string,
) => Promise<{ ok: true; url: string; expiresAt: string } | { ok: false; error: string }>;

function BookmarkButton({
  questionNumber,
  bookmarked,
  disabled,
  onToggle,
}: {
  questionNumber: number;
  bookmarked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={bookmarked}
      aria-label={bookmarked ? `Remove bookmark for question ${questionNumber}` : `Bookmark question ${questionNumber}`}
      onClick={onToggle}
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
  );
}

function PictureTileImage({
  mediaAssetId,
  initialUrl,
  alt,
  onRenewImageUrl,
}: {
  mediaAssetId: string | null;
  initialUrl: string | null;
  alt: string;
  onRenewImageUrl?: RenewImageUrlFn;
}) {
  const [url, setUrl] = useState<string | null>(initialUrl);
  const [retried, setRetried] = useState(false);
  const [failed, setFailed] = useState(!initialUrl);

  async function handleError() {
    if (retried || !mediaAssetId || !onRenewImageUrl) {
      setFailed(true);
      return;
    }
    setRetried(true);
    try {
      const refreshed = await onRenewImageUrl(mediaAssetId);
      if (refreshed.ok) {
        setUrl(refreshed.url);
        setFailed(false);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    }
  }

  if (failed || !url) {
    return (
      <div className="flex h-[210px] w-full items-center justify-center rounded bg-[#F7FAFA] p-3 text-center text-xs text-[#666666]">
        {alt}
      </div>
    );
  }

  return (
    // Presigned R2 image URLs are short-lived and renewed on demand; native img avoids optimizer caching.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      onError={() => void handleError()}
      className="h-[210px] w-full object-contain sm:h-[224px]"
    />
  );
}

export function ListeningPartOne({
  question,
  selectedOptionId,
  bookmarked,
  disabled,
  onSelect,
  onToggleBookmark,
  onRenewImageUrl,
}: {
  question: ListeningPictureQuestion;
  selectedOptionId: string;
  bookmarked: boolean;
  disabled: boolean;
  onSelect: (response: SavedTestResponse) => void;
  onToggleBookmark: () => void;
  onRenewImageUrl?: RenewImageUrlFn;
}) {
  return (
    <div className="max-w-[1220px] space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span
            className="inline-flex h-[27px] min-w-[29px] shrink-0 items-center justify-center border border-[#418EC8] bg-white px-1.5 text-sm font-bold text-[#1A1A1A]"
            aria-hidden="true"
          >
            {question.questionNumber}
          </span>
          <h2 className="text-base font-bold leading-6 text-[#1A1A1A]">
            <span className="sr-only">Question {question.questionNumber}. </span>
            {question.stem}
          </h2>
        </div>
        <BookmarkButton
          questionNumber={question.questionNumber}
          bookmarked={bookmarked}
          disabled={disabled}
          onToggle={onToggleBookmark}
        />
      </div>

      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="sr-only">
          Question {question.questionNumber}: {question.stem}
        </legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-10">
          {question.options.map((option) => {
            const isSelected = selectedOptionId === option.id;
            return (
              <label
                key={option.id}
                data-testid={`picture-option-${option.id}`}
                className={`flex min-h-[274px] w-full max-w-[340px] cursor-pointer flex-col items-center justify-between gap-3 rounded-sm border bg-white p-4 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#007E86] ${
                  isSelected ? "border-[#007E86] ring-1 ring-[#007E86]" : "border-[#D5D5D5] hover:border-[#999999]"
                } ${disabled ? "cursor-not-allowed opacity-70" : ""}`}
              >
                <div className="flex w-full flex-1 items-center justify-center">
                  <PictureTileImage
                    key={`${question.itemId}:${option.id}:${option.media?.mediaAssetId ?? "none"}`}
                    mediaAssetId={option.media?.mediaAssetId ?? null}
                    initialUrl={option.media?.url ?? null}
                    alt={option.alt}
                    onRenewImageUrl={onRenewImageUrl}
                  />
                </div>
                <span className="flex min-h-8 min-w-8 items-center justify-center">
                  <input
                    type="radio"
                    name={`listening-q-${question.itemId}`}
                    value={option.id}
                    checked={isSelected}
                    disabled={disabled}
                    aria-label={option.alt}
                    onChange={() => onSelect({ optionId: option.id })}
                    className="size-4 accent-[#007E86]"
                  />
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
