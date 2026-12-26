"use client";

import { useMemo, useState, useSyncExternalStore, type ComponentProps } from "react";
import { DigitalReadingParts } from "@/features/exercises/reading/DigitalReadingParts";
import type { ReadingPaperWorkspace } from "@/features/exercises/reading/ReadingPaperWorkspace";
import { loadDigitalReadingView } from "@/features/exercises/reading/digital-view-state";
import { isItemAnswered } from "@/features/exercises/reading/presentation";
import { saveReadingViewState, type DigitalReadingView } from "@/features/exercises/reading/view-state";
import { DigitalPaperShell } from "@/features/exercises/test-runner/DigitalPaperShell";
import { PaperConfirmation } from "@/features/exercises/test-runner/PaperConfirmation";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";

const subscribe = () => () => {};

export function DigitalReadingWorkspace({
  attemptId,
  model,
  responses,
  saveStatus,
  actionError,
  announcement,
  remainingMs,
  submitting,
  expired,
  checkingDeadline = false,
  deadlineCheckFailed = false,
  onRetryDeadlineCheck,
  learnerName,
  onUpdateAnswer,
  onFlushSave,
  onRetrySave,
  onSubmit,
}: ComponentProps<typeof ReadingPaperWorkspace> & {
  expired: boolean;
  checkingDeadline?: boolean;
  deadlineCheckFailed?: boolean;
  onRetryDeadlineCheck?: () => void;
  learnerName?: string;
}) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const [initialResponses] = useState(responses);
  const [localView, setLocalView] = useState<DigitalReadingView | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [focusSeq, setFocusSeq] = useState(0);
  const initialView = useMemo(
    () => loadDigitalReadingView(hydrated ? attemptId : null, model, initialResponses),
    [attemptId, model, initialResponses, hydrated],
  );
  const view = localView ?? initialView;
  const navigation = buildPaperNavigation(model.parts, view.currentId, view.lastByPart, view.bookmarks, responses, isItemAnswered);
  const { current } = navigation;
  const part = model.parts.find((entry) => entry.items.some((item) => item.itemId === current.itemId))!;

  function updateView(next: DigitalReadingView) {
    setLocalView(next);
    saveReadingViewState(attemptId, next);
  }

  function selectQuestion(number: number) {
    if (number === current.questionNumber) return;
    const targetPart = model.parts.find((entry) => entry.items.some((item) => item.questionNumber === number));
    const target = targetPart?.items.find((item) => item.questionNumber === number);
    if (!targetPart || !target) return;
    onFlushSave();
    updateView({
      ...view,
      currentId: target.itemId,
      lastByPart: { ...view.lastByPart, [part.partId]: current.itemId, [targetPart.partId]: target.itemId },
    });
  }

  function navigate(number: number) {
    selectQuestion(number);
    setFocusSeq((seq) => seq + 1);
  }

  function toggleBookmark() {
    updateView({
      ...view,
      bookmarks: current.bookmarked
        ? view.bookmarks.filter((id) => id !== current.itemId)
        : [...view.bookmarks, current.itemId],
    });
  }

  const showConfirmation = confirming || expired || submitting || checkingDeadline;
  const status = checkingDeadline ? (
    deadlineCheckFailed ? (
      <div role="alert">
        Could not load saved answers. Retrying…
        <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={onRetryDeadlineCheck}>
          Retry now
        </button>
      </div>
    ) : <p role="status">Checking saved answers…</p>
  ) : (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {announcement && <span role="status">{announcement}</span>}
      <span role="status">
        {!expired && (saveStatus === "pending" || saveStatus === "saving") && " Saving…"}
        {!expired && saveStatus === "saved" && " Answers saved"}
        {!expired && saveStatus === "error" && " Auto-save failed"}
      </span>
      {!expired && !submitting && saveStatus === "error" && (
        <button type="button" className="min-h-11 font-semibold underline" onClick={onRetrySave}>
          Retry save
        </button>
      )}
      {actionError && <p role="alert" className="text-destructive">{actionError}</p>}
    </div>
  );

  return (
    <DigitalPaperShell
      title={model.title}
      learnerName={learnerName}
      remainingMs={remainingMs}
      status={showConfirmation ? null : status}
      navigation={showConfirmation ? null : navigation}
      instructions={showConfirmation ? null : (
        <div className="rounded border bg-card px-4 py-2">
          <h2 className="font-bold">{part.questionRangeLabel}</h2>
          <p>{part.instructions}</p>
        </div>
      )}
      onNavigate={navigate}
      onConfirm={() => {
        onFlushSave();
        setConfirming(true);
      }}
    >
      {showConfirmation ? (
        <PaperConfirmation
          mode={expired || checkingDeadline ? "reading_expired" : "reading_editable"}
          unanswered={navigation.unanswered}
          checkingDeadline={checkingDeadline}
          status={status}
          submitting={submitting}
          onReturn={() => {
            setConfirming(false);
            navigate(current.questionNumber);
          }}
          onSubmit={onSubmit}
        />
      ) : (
        <DigitalReadingParts
          key={part.partId}
          part={part}
          questionNumber={current.questionNumber}
          bookmark={
            <button
              type="button"
              aria-pressed={current.bookmarked}
              aria-label={`Bookmark question ${current.questionNumber}`}
              className="inline-grid size-11 shrink-0 place-items-center rounded align-middle hover:bg-accent"
              onClick={toggleBookmark}
            >
              <svg width="22" height="24" viewBox="0 0 22 24" stroke="currentColor" strokeWidth="2"
                fill={current.bookmarked ? "currentColor" : "none"} aria-hidden="true"
                className={current.bookmarked ? "text-amber-700 dark:text-amber-300" : ""}>
                <path d="M4 3h14v18l-7-5-7 5z" strokeLinejoin="round" />
              </svg>
            </button>
          }
          focusSeq={focusSeq + Number(hydrated)}
          responses={responses}
          onUpdateAnswer={onUpdateAnswer}
          onSelectQuestion={selectQuestion}
        />
      )}
    </DigitalPaperShell>
  );
}
