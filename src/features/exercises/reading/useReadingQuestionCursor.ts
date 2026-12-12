"use client";

import { type RefObject, useEffect, useRef, useState } from "react";

export function focusElementIntoView(element: HTMLElement | null, preserveScrollIfVisible = false): void {
  if (!element) return;
  const rect = element.getBoundingClientRect();
  const inViewport = rect.top >= 0 && rect.bottom <= window.innerHeight;
  if ((!preserveScrollIfVisible || !inViewport) && typeof element.scrollIntoView === "function") {
    element.scrollIntoView({ block: "center" });
  }
  element.focus({ preventScroll: true });
}

export function useReadingQuestionCursor({
  itemCount,
  cursor,
  focusTargetSeq = null,
  preserveScrollIfVisible = false,
  onCursorChange,
}: {
  itemCount: number;
  cursor: number;
  focusTargetSeq?: number | null;
  preserveScrollIfVisible?: boolean;
  onCursorChange: (nextCursor: number) => void;
}) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const questionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const shouldFocusHeadingRef = useRef(false);
  const lastSeqRef = useRef<number | null>(null);

  const safeCursor = Math.max(0, Math.min(itemCount - 1, cursor));

  useEffect(() => {
    const seqTriggered =
      focusTargetSeq !== null &&
      focusTargetSeq !== undefined &&
      focusTargetSeq !== lastSeqRef.current;
    if (seqTriggered) {
      lastSeqRef.current = focusTargetSeq;
    }

    if (!shouldFocusHeadingRef.current && !seqTriggered) return;
    shouldFocusHeadingRef.current = false;
    focusElementIntoView(questionHeadingRef.current, preserveScrollIfVisible);
  }, [safeCursor, focusTargetSeq, preserveScrollIfVisible]);

  function moveCursor(next: number) {
    shouldFocusHeadingRef.current = true;
    onCursorChange(next);
  }

  return {
    safeCursor,
    reviewOpen,
    setReviewOpen,
    questionHeadingRef,
    moveCursor,
  };
}

/** Focuses a target element inside a whole-passage reading part whenever a new focusTarget sequence arrives. */
export function useReadingFocusTarget<T extends HTMLElement>(
  focusTarget: { questionNumber: number; seq: number } | null | undefined,
  elementRefs: RefObject<Record<number, T | null>>,
): void {
  const lastSeqRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusTarget || focusTarget.seq === lastSeqRef.current) return;
    lastSeqRef.current = focusTarget.seq;
    focusElementIntoView(elementRefs.current[focusTarget.questionNumber] ?? null);
  }, [focusTarget, elementRefs]);
}
