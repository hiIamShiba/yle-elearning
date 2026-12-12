"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { PartFiveMcCloze } from "@/features/exercises/reading/PartFiveMcCloze";
import { PartFourGappedText } from "@/features/exercises/reading/PartFourGappedText";
import { PartOneNotices } from "@/features/exercises/reading/PartOneNotices";
import { PartSixOpenCloze } from "@/features/exercises/reading/PartSixOpenCloze";
import { PartThreeComprehension } from "@/features/exercises/reading/PartThreeComprehension";
import { PartTwoMatching } from "@/features/exercises/reading/PartTwoMatching";
import {
  isItemAnswered,
  type ReadingPaperModel,
  type ReadingPartModel,
} from "@/features/exercises/reading/presentation";
import { focusElementIntoView } from "@/features/exercises/reading/useReadingQuestionCursor";
import {
  loadSavedReadingViewState,
  resolveInitialReadingViewState,
  saveReadingViewState,
  type ReadingViewState,
} from "@/features/exercises/reading/view-state";
import { formatRemainingTime } from "@/features/exercises/test-runner/constants";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

const subscribeNoop = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
}

function formatAnswerSummary(
  part: ReadingPartModel,
  itemId: string,
  response: SavedTestResponse | undefined,
): string | null {
  if (part.role === "open_cloze") {
    const text = response?.text?.trim();
    return text ? text : null;
  }
  const optionId = response?.optionId?.trim();
  if (!optionId) return null;

  if (part.role === "matching_people") {
    const opt = part.bank.find((entry) => entry.id === optionId);
    return opt ? `${opt.label} · ${opt.title}` : optionId;
  }
  if (part.role === "missing_sentences") {
    const opt = part.bank.find((entry) => entry.id === optionId);
    return opt ? opt.label : optionId;
  }
  if (part.role === "notices" || part.role === "comprehension") {
    const item = part.items.find((entry) => entry.itemId === itemId);
    const opt = item?.options.find((entry) => entry.id === optionId);
    return opt ? opt.label : optionId;
  }
  const item = part.items.find((entry) => entry.itemId === itemId);
  const opt = item?.options.find((entry) => entry.id === optionId);
  return opt ? `${opt.label} · ${opt.text}` : optionId;
}

export function ReadingPaperWorkspace({
  attemptId,
  model,
  responses,
  saveStatus,
  actionError,
  announcement,
  remainingMs,
  submitting,
  onUpdateAnswer,
  onFlushSave,
  onRetrySave,
  onSubmit,
}: {
  attemptId: string;
  model: ReadingPaperModel;
  responses: Record<string, SavedTestResponse>;
  saveStatus: "idle" | "pending" | "saving" | "saved" | "error";
  actionError: string | null;
  announcement: string | null;
  remainingMs: number | null;
  submitting: boolean;
  onUpdateAnswer: (itemId: string, nextValue: SavedTestResponse) => void;
  onFlushSave: () => void;
  onRetrySave: () => void;
  onSubmit: () => void;
}) {
  const isHydrated = useIsHydrated();
  // Capture the initial responses once per attempt so fallback resume never hijacks active typing or answering.
  const [initialResponses] = useState<Record<string, SavedTestResponse>>(() => responses);
  const [userViewState, setUserViewState] = useState<ReadingViewState | null>(null);
  const [activeFocusTarget, setActiveFocusTarget] = useState<{
    partIndex: number;
    questionNumber: number;
    seq: number;
  } | null>(null);
  const focusSeqRef = useRef(0);
  const partHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const shouldFocusPartHeadingRef = useRef(false);

  const savedView = useMemo(
    () => isHydrated ? loadSavedReadingViewState(attemptId) : null,
    [attemptId, isHydrated],
  );
  const viewState = useMemo(
    () => userViewState ?? resolveInitialReadingViewState(model, initialResponses, savedView),
    [initialResponses, model, savedView, userViewState],
  );

  function updateViewState(updater: (prev: ReadingViewState) => ReadingViewState) {
    setUserViewState((prev) => {
      const next = updater(prev ?? viewState);
      saveReadingViewState(attemptId, next);
      return next;
    });
  }

  useEffect(() => {
    if (!shouldFocusPartHeadingRef.current) return;
    shouldFocusPartHeadingRef.current = false;
    focusElementIntoView(partHeadingRef.current);
  }, [viewState.activePartIndex, viewState.showingFinalReview, viewState.startedParts]);

  const partCounts = useMemo(
    () =>
      model.parts.map((part) => {
        const answered = part.items.filter((item) => isItemAnswered(responses[item.itemId])).length;
        return { answered, total: part.items.length };
      }),
    [model.parts, responses],
  );

  const totalAnswered = useMemo(
    () => partCounts.reduce((acc, entry) => acc + entry.answered, 0),
    [partCounts],
  );
  const totalUnanswered = model.totalQuestions - totalAnswered;

  const activePart = model.parts[viewState.activePartIndex] ?? model.parts[0];
  const isPartStarted = Boolean(viewState.startedParts[viewState.activePartIndex]);

  function selectPart(nextIndex: number, focusHeading = true) {
    if (nextIndex < 0 || nextIndex >= model.parts.length) return;
    onFlushSave();
    if (focusHeading) shouldFocusPartHeadingRef.current = true;
    updateViewState((prev) => ({
      ...prev,
      activePartIndex: nextIndex,
      showingFinalReview: false,
      pendingReviewTarget: null,
    }));
  }

  function openFinalReview() {
    onFlushSave();
    shouldFocusPartHeadingRef.current = true;
    updateViewState((prev) => ({
      ...prev,
      showingFinalReview: true,
      pendingReviewTarget: null,
    }));
  }

  function startCurrentPart() {
    const pendingTarget =
      viewState.pendingReviewTarget &&
      viewState.pendingReviewTarget.partIndex === viewState.activePartIndex
        ? viewState.pendingReviewTarget
        : null;

    if (pendingTarget) {
      focusSeqRef.current += 1;
      setActiveFocusTarget({
        partIndex: pendingTarget.partIndex,
        questionNumber: pendingTarget.questionNumber,
        seq: focusSeqRef.current,
      });
    } else {
      shouldFocusPartHeadingRef.current = true;
    }

    updateViewState((prev) => {
      const nextStarted = [...prev.startedParts];
      nextStarted[prev.activePartIndex] = true;
      return {
        ...prev,
        startedParts: nextStarted,
        pendingReviewTarget: null,
      };
    });
  }

  function jumpToQuestionFromReview(partIndex: number, itemIndex: number, questionNumber: number) {
    const alreadyStarted = Boolean(viewState.startedParts[partIndex]);
    if (alreadyStarted) {
      focusSeqRef.current += 1;
      setActiveFocusTarget({
        partIndex,
        questionNumber,
        seq: focusSeqRef.current,
      });
    } else {
      shouldFocusPartHeadingRef.current = true;
    }

    updateViewState((prev) => {
      const nextCursors = [...prev.cursors];
      nextCursors[partIndex] = itemIndex;
      const nextGapByPart =
        partIndex === 3
          ? { ...prev.activeGapByPart, 3: questionNumber }
          : prev.activeGapByPart;
      return {
        ...prev,
        activePartIndex: partIndex,
        cursors: nextCursors,
        activeGapByPart: nextGapByPart,
        showingFinalReview: false,
        pendingReviewTarget: prev.startedParts[partIndex]
          ? null
          : { partIndex, questionNumber },
      };
    });
  }

  // A resumed passage shows every question, so its cursor alone cannot reveal the first empty gap.
  const resumeItem = isHydrated && !savedView && !userViewState && isPartStarted &&
    (activePart.role === "mc_cloze" || activePart.role === "open_cloze")
    ? activePart.items[viewState.cursors[viewState.activePartIndex]]
    : null;
  const currentFocusTarget = resumeItem
    ? { questionNumber: resumeItem.questionNumber, seq: 0 }
    : activeFocusTarget?.partIndex === viewState.activePartIndex ? activeFocusTarget : null;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl font-semibold text-foreground wrap-anywhere">{model.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span role="status" aria-live="polite">
              {saveStatus === "pending" || saveStatus === "saving"
                ? "Saving…"
                : saveStatus === "saved"
                  ? "Answers saved"
                  : saveStatus === "error"
                    ? "Auto-save failed — answers stay queued locally"
                    : "Answers auto-save as you work"}
            </span>
            {saveStatus === "error" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRetrySave}
                className="h-7 px-2.5 text-xs"
              >
                Retry save
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {remainingMs !== null ? (
            <div
              aria-label="Time remaining"
              aria-live="off"
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-semibold tabular-nums text-foreground"
            >
              Time remaining: {formatRemainingTime(remainingMs)}
            </div>
          ) : (
            <span className="rounded-lg bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">
              Untimed practice
            </span>
          )}

          <Button
            type="button"
            variant={viewState.showingFinalReview ? "default" : "outline"}
            className="min-h-11"
            onClick={openFinalReview}
          >
            Review &amp; submit ({totalAnswered}/{model.totalQuestions})
          </Button>
        </div>
      </header>

      {announcement && (
        <p
          role="status"
          className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-medium text-foreground"
        >
          {announcement}
        </p>
      )}

      {actionError && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {actionError}
        </p>
      )}

      <nav aria-label="Reading parts" className="flex flex-wrap gap-2">
        {model.parts.map((part, idx) => {
          const counts = partCounts[idx]!;
          const isCurrent = !viewState.showingFinalReview && idx === viewState.activePartIndex;
          return (
            <Button
              key={part.partId}
              type="button"
              size="sm"
              variant={isCurrent ? "default" : "outline"}
              aria-label={`${part.title} (${counts.answered}/${counts.total})`}
              aria-current={isCurrent ? "step" : undefined}
              className="min-h-11"
              onClick={() => selectPart(idx)}
            >
              Part {part.position}{" "}
              <span className="ml-1 tabular-nums opacity-85">
                ({counts.answered}/{counts.total})
              </span>
            </Button>
          );
        })}
      </nav>

      {viewState.showingFinalReview ? (
        <section
          aria-label="Final review"
          className="space-y-6 rounded-xl border border-border bg-card p-5 sm:p-6"
        >
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wider text-primary">
              Final review
            </span>
            <h2
              ref={partHeadingRef}
              tabIndex={-1}
              className="text-2xl font-semibold text-foreground outline-none"
            >
              Review your answers before submitting
            </h2>
            <p className="text-sm text-muted-foreground">
              Answered: <strong className="text-foreground">{totalAnswered}</strong> of{" "}
              {model.totalQuestions} · Unanswered:{" "}
              <strong className="text-foreground">{totalUnanswered}</strong>
            </p>
          </div>

          <div className="space-y-5">
            {model.parts.map((part, partIdx) => {
              const counts = partCounts[partIdx]!;
              return (
                <div
                  key={part.partId}
                  className="space-y-3 rounded-xl border border-border bg-background p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-foreground">{part.title}</h3>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {counts.answered} / {counts.total} answered
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {part.items.map((item, itemIdx) => {
                      const summary = formatAnswerSummary(part, item.itemId, responses[item.itemId]);
                      return (
                        <button
                          key={item.itemId}
                          type="button"
                          onClick={() =>
                            jumpToQuestionFromReview(partIdx, itemIdx, item.questionNumber)
                          }
                          className="flex min-h-11 items-baseline justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2 text-left text-sm transition hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <span className="min-w-0 wrap-anywhere">
                            <strong className="font-semibold">Q{item.questionNumber}</strong>
                            {" · "}
                            <span
                              className={summary ? "text-foreground" : "text-muted-foreground"}
                            >
                              {summary ?? "Unanswered"}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-medium text-primary">
                            Revisit
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => selectPart(viewState.activePartIndex)}
            >
              ← Back to paper
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={submitting}
              onClick={onSubmit}
            >
              {submitting ? "Submitting…" : "Submit test"}
            </Button>
          </div>
        </section>
      ) : !isPartStarted ? (
        <section
          aria-label={`${activePart.title} introduction`}
          className="space-y-5 rounded-xl border border-border bg-card p-5 sm:p-7"
        >
          <div className="space-y-1">
            <span className="block text-xs font-bold uppercase tracking-wider text-primary">
              Part {activePart.position} of 6 · {activePart.questionRangeLabel} ·{" "}
              {activePart.items.length} questions
            </span>
            <h2
              ref={partHeadingRef}
              tabIndex={-1}
              className="font-serif text-2xl font-semibold text-foreground outline-none sm:text-3xl"
            >
              {activePart.title}
            </h2>
          </div>

          <div className="space-y-4 rounded-xl border border-border bg-muted/40 p-5 sm:p-6">
            <h3 className="text-base font-semibold text-foreground">What you’ll do</h3>
            <p className="max-w-[65ch] text-sm leading-relaxed text-foreground">
              {activePart.instructions}
            </p>
            <Button type="button" className="min-h-11" onClick={startCurrentPart}>
              Start part →
            </Button>
          </div>
        </section>
      ) : (
        <section
          aria-label={activePart.title}
          className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6"
        >
          <div className="space-y-1">
            <span className="block text-xs font-bold uppercase tracking-wider text-primary">
              Part {activePart.position} of 6 · {activePart.questionRangeLabel}
            </span>
            <h2
              ref={partHeadingRef}
              tabIndex={-1}
              className="font-serif text-2xl font-semibold text-foreground outline-none sm:text-3xl"
            >
              {activePart.title}
            </h2>
            {activePart.role !== "open_cloze" && (
              <p className="text-sm text-muted-foreground">{activePart.instructions}</p>
            )}
          </div>

          {activePart.role === "notices" && (
            <PartOneNotices
              part={activePart}
              cursor={viewState.cursors[0] ?? 0}
              focusTargetSeq={currentFocusTarget?.seq ?? null}
              responses={responses}
              disabled={submitting}
              hasNextPart={true}
              onCursorChange={(nextCursor) =>
                updateViewState((prev) => {
                  const cursors = [...prev.cursors];
                  cursors[0] = nextCursor;
                  return { ...prev, cursors };
                })
              }
              onSelectOption={(itemId, optionId) => onUpdateAnswer(itemId, { optionId })}
              onNextPart={() => selectPart(1)}
            />
          )}

          {activePart.role === "matching_people" && (
            <PartTwoMatching
              part={activePart}
              cursor={viewState.cursors[1] ?? 0}
              focusTargetSeq={currentFocusTarget?.seq ?? null}
              responses={responses}
              disabled={submitting}
              hasNextPart={true}
              onCursorChange={(nextCursor) =>
                updateViewState((prev) => {
                  const cursors = [...prev.cursors];
                  cursors[1] = nextCursor;
                  return { ...prev, cursors };
                })
              }
              onSelectOption={(itemId, optionId) => onUpdateAnswer(itemId, { optionId })}
              onClearOption={(itemId) => onUpdateAnswer(itemId, {})}
              onNextPart={() => selectPart(2)}
            />
          )}

          {activePart.role === "comprehension" && (
            <PartThreeComprehension
              part={activePart}
              cursor={viewState.cursors[2] ?? 0}
              focusTargetSeq={currentFocusTarget?.seq ?? null}
              responses={responses}
              disabled={submitting}
              hasNextPart={true}
              onCursorChange={(nextCursor) =>
                updateViewState((prev) => {
                  const cursors = [...prev.cursors];
                  cursors[2] = nextCursor;
                  return { ...prev, cursors };
                })
              }
              onSelectOption={(itemId, optionId) => onUpdateAnswer(itemId, { optionId })}
              onNextPart={() => selectPart(3)}
            />
          )}

          {activePart.role === "missing_sentences" && (
            <PartFourGappedText
              part={activePart}
              activeGap={viewState.activeGapByPart[3] ?? activePart.items[0]?.questionNumber ?? 16}
              focusTarget={currentFocusTarget}
              responses={responses}
              disabled={submitting}
              hasPreviousPart={true}
              hasNextPart={true}
              onSelectGap={(questionNumber) =>
                updateViewState((prev) => ({
                  ...prev,
                  activeGapByPart: { ...prev.activeGapByPart, 3: questionNumber },
                }))
              }
              onSelectOption={(itemId, optionId) => onUpdateAnswer(itemId, { optionId })}
              onClearOption={(itemId) => onUpdateAnswer(itemId, {})}
              onPreviousPart={() => selectPart(2)}
              onNextPart={() => selectPart(4)}
            />
          )}

          {activePart.role === "mc_cloze" && (
            <PartFiveMcCloze
              part={activePart}
              focusTarget={currentFocusTarget}
              responses={responses}
              disabled={submitting}
              hasPreviousPart={true}
              hasNextPart={true}
              onSelectOption={(itemId, optionId) => onUpdateAnswer(itemId, { optionId })}
              onPreviousPart={() => selectPart(3)}
              onNextPart={() => selectPart(5)}
            />
          )}

          {activePart.role === "open_cloze" && (
            <PartSixOpenCloze
              part={activePart}
              focusTarget={currentFocusTarget}
              responses={responses}
              disabled={submitting}
              onTextChange={(itemId, text) => onUpdateAnswer(itemId, text ? { text } : {})}
            />
          )}
        </section>
      )}
    </div>
  );
}
