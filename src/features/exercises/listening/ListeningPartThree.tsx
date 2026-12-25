"use client";

import { useEffect, useRef } from "react";
import type { ListeningNoteLine } from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function ListeningPartThree({
  noteTitle,
  noteLines,
  currentItemId,
  bookmarkedItemIds,
  responses,
  disabled,
  focusRequestSeq,
  onFocusItem,
  onChangeText,
  onToggleBookmark,
}: {
  noteTitle: string | null;
  noteLines: readonly ListeningNoteLine[];
  currentItemId: string;
  bookmarkedItemIds: readonly string[];
  responses: Readonly<Record<string, SavedTestResponse>>;
  disabled: boolean;
  focusRequestSeq: number;
  onFocusItem: (itemId: string) => void;
  onChangeText: (itemId: string, text: string) => void;
  onToggleBookmark: (itemId: string) => void;
}) {
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const bookmarkSet = new Set(bookmarkedItemIds);

  useEffect(() => {
    if (focusRequestSeq === 0) return;
    const el = inputRefs.current.get(currentItemId);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: "nearest" });
  }, [currentItemId, focusRequestSeq]);

  return (
    <div className="max-w-[1220px] space-y-6">
      {noteTitle && (
        <h2 className="text-2xl font-bold leading-tight text-[#1A1A1A]">{noteTitle}</h2>
      )}

      <div className="space-y-6">
        {noteLines.map((line, lineIdx) => {
          const lineGapItemIds = line.segments
            .filter((seg): seg is Extract<typeof seg, { kind: "gap" }> => seg.kind === "gap")
            .map((seg) => seg);
          const activeGapOnLine = lineGapItemIds.find((gap) => gap.itemId === currentItemId) ?? null;

          return (
            <div key={lineIdx} className="flex items-center justify-between gap-4">
              <p className="min-w-0 flex-1 text-base leading-8 text-[#1A1A1A]">
                {line.segments.map((segment, segIdx) => {
                  if (segment.kind === "text") {
                    return <span key={segIdx}>{segment.text}</span>;
                  }

                  const value = responses[segment.itemId]?.text ?? "";
                  const isCurrent = segment.itemId === currentItemId;
                  const isEmpty = value.length === 0;

                  return (
                    <span key={segment.itemId} className="relative mx-1 inline-flex items-center align-middle">
                      <input
                        ref={(node) => {
                          if (node) inputRefs.current.set(segment.itemId, node);
                          else inputRefs.current.delete(segment.itemId);
                        }}
                        type="text"
                        inputMode="text"
                        autoComplete="off"
                        spellCheck={false}
                        value={value}
                        disabled={disabled}
                        aria-label={`Question ${segment.questionNumber}`}
                        data-testid={`gap-input-${segment.questionNumber}`}
                        onFocus={() => onFocusItem(segment.itemId)}
                        onChange={(event) => onChangeText(segment.itemId, event.target.value)}
                        className={`h-[28px] w-[140px] max-w-[46vw] rounded-[2px] border bg-white px-2 text-sm text-[#1A1A1A] focus:outline-none sm:w-[180px] ${
                          isCurrent
                            ? "border-[#418EC8] ring-1 ring-[#418EC8]"
                            : "border-[#9A9A9A] focus:border-[#418EC8] focus:ring-1 focus:ring-[#418EC8]"
                        } ${disabled ? "cursor-not-allowed opacity-70" : ""}`}
                      />
                      {isEmpty && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-bold text-[#1A1A1A]"
                        >
                          {segment.questionNumber}
                        </span>
                      )}
                    </span>
                  );
                })}
              </p>

              <div className="flex w-10 shrink-0 justify-end">
                {activeGapOnLine && (
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={bookmarkSet.has(activeGapOnLine.itemId)}
                    aria-label={
                      bookmarkSet.has(activeGapOnLine.itemId)
                        ? `Remove bookmark for question ${activeGapOnLine.questionNumber}`
                        : `Bookmark question ${activeGapOnLine.questionNumber}`
                    }
                    onClick={() => onToggleBookmark(activeGapOnLine.itemId)}
                    className={`inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded border px-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007E86] ${
                      bookmarkSet.has(activeGapOnLine.itemId)
                        ? "border-[#B45309] bg-[#FEF3C7] text-[#92400E]"
                        : "border-transparent text-[#666666] hover:border-[#D5D5D5] hover:bg-white"
                    }`}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill={bookmarkSet.has(activeGapOnLine.itemId) ? "currentColor" : "none"}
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
          );
        })}
      </div>
    </div>
  );
}
