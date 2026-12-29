"use client";

import { PendingLink as Link } from "@/components/pending-link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type {
  StructuredExercisePartPayload,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import {
  computeServerClockOffsetMs,
  formatRemainingTime,
  resolveTimerMilestoneAnnouncement,
  type TimerMilestone,
} from "@/features/exercises/test-runner/constants";
import { ReadingPaperWorkspace } from "@/features/exercises/reading/ReadingPaperWorkspace";
import { DigitalReadingWorkspace } from "@/features/exercises/reading/DigitalReadingWorkspace";
import { groupReadingScores } from "@/features/exercises/reading/score-grouping";
import { saveReadingViewState } from "@/features/exercises/reading/view-state";
import { TestLaunchPanel } from "@/features/exercises/test-runner/TestLaunchPanel";
import { PaperResult } from "@/features/exercises/test-runner/PaperResult";
import {
  buildReadingPaperModel,
  getOtherOptionOwner,
  isUniqueOptionReadingPart,
} from "@/features/exercises/reading/presentation";
import { PartAudioPlayer } from "@/features/exercises/test-runner/PartAudioPlayer";
import {
  finalizeTimedTestAction,
  renewPartMediaUrlAction,
  saveTimedTestAnswersAction,
  startTimedTestAction,
} from "@/features/exercises/test-runner/actions";
import { readingChanges, toResponsePayload } from "@/features/exercises/test-runner/response-payload";
import {
  createTimedSyncCoordinator,
  type TimedSaveStatus,
} from "@/features/exercises/test-runner/sync-coordinator";
import type {
  ActiveTimedAttempt,
  FinalizedTimedTestResult,
  SavedTestResponse,
  TimedTestInitialState,
} from "@/features/exercises/test-runner/types";

type TimedTestRunnerProps = {
  paperRevision: number;
  learnerName?: string;
  digitalStart?: boolean;
  payload: StructuredExercisePayload;
  initialState: TimedTestInitialState;
  assignmentId?: string | null;
  previousReviewAttemptId?: string | null;
};

type RunnerViewState =
  | { view: "reloading" }
  | { view: "setup" }
  | { view: "active"; attempt: ActiveTimedAttempt }
  | { view: "result"; result: FinalizedTimedTestResult };

function readServerClockMs(clockOffsetMs: number) {
  return Date.now() + clockOffsetMs;
}

function PartStimulusView({ part }: { part: StructuredExercisePartPayload }) {
  const { stimulus, stimulusImage } = part;

  return (
    <div className="space-y-4">
      {stimulusImage && (
        <figure className="overflow-hidden rounded-xl border bg-background p-3">
          {/* Presigned R2 object URL expires every 5 minutes; native img avoids optimizer caching. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={stimulusImage.url}
            alt={stimulusImage.altText ?? part.title}
            className="max-h-96 w-full object-contain"
          />
        </figure>
      )}

      {stimulus.kind === "notices" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {stimulus.cards.map((card) => (
            <article
              key={card.id}
              className="flex flex-col justify-between rounded-xl border bg-background p-4 shadow-xs"
            >
              <div className="space-y-1.5">
                {card.label && (
                  <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                    {card.label}
                  </p>
                )}
                {card.heading && <h3 className="text-sm font-semibold">{card.heading}</h3>}
                <p className="whitespace-pre-wrap text-sm leading-6">{card.body}</p>
              </div>
              {card.footer && (
                <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">{card.footer}</p>
              )}
            </article>
          ))}
        </div>
      )}

      {stimulus.kind === "option_bank" && (
        <section
          aria-label={stimulus.heading ?? "Options"}
          className="rounded-xl border bg-background p-4 space-y-3"
        >
          {stimulus.heading && <h3 className="text-sm font-semibold">{stimulus.heading}</h3>}
          <ul className="space-y-2 text-sm">
            {stimulus.options.map((opt) => (
              <li key={opt.id} className="rounded-lg border p-3 leading-6">
                <span className="font-semibold">{opt.label}.</span> {opt.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      {stimulus.kind === "passage" && (
        <article className="rounded-xl border bg-background p-5 space-y-3">
          {stimulus.title && <h3 className="text-base font-semibold">{stimulus.title}</h3>}
          <div className="space-y-3 text-sm leading-7">
            {stimulus.paragraphs.map((paragraph, idx) => (
              <p key={idx} className="whitespace-pre-wrap">
                {paragraph}
              </p>
            ))}
          </div>
        </article>
      )}
    </div>
  );
}

export function TimedTestRunner({
  paperRevision,
  learnerName,
  digitalStart = false,
  payload,
  initialState,
  assignmentId = null,
  previousReviewAttemptId = null,
}: TimedTestRunnerProps) {
  const exerciseType =
    payload.exerciseType === "listening_test" ? "listening_test" : "reading_test";

  const [viewState, setViewState] = useState<RunnerViewState>(() => {
    if (initialState.status === "active") {
      return { view: "active", attempt: initialState.attempt };
    }
    if (initialState.status === "expired_finalized") {
      return { view: "result", result: initialState.result };
    }
    return { view: "setup" };
  });

  const [activePartId, setActivePartId] = useState<string>(payload.parts[0]?.id ?? "");
  const [responses, setResponses] = useState<Record<string, SavedTestResponse>>(() =>
    initialState.status === "active" ? initialState.attempt.answers : {},
  );
  const [saveStatus, setSaveStatus] = useState<TimedSaveStatus>("idle");
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deadlineCheckFailed, setDeadlineCheckFailed] = useState(false);

  const [nowMs, setNowMs] = useState<number>(() =>
    initialState.status === "active" ? Date.parse(initialState.attempt.serverNow) : 0,
  );
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const announcedMilestoneRef = useRef<TimerMilestone | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const editRevisionRef = useRef(0);
  const clockOffsetMsRef = useRef(0);
  const touchedItemIdsRef = useRef<Set<string>>(
    new Set(initialState.status === "active" ? Object.keys(initialState.attempt.answers) : []),
  );
  const savedRef = useRef({ ...responses });
  const responsesRef = useRef(responses);
  useEffect(() => {
    responsesRef.current = responses;
  }, [responses]);

  const readingModel = useMemo(() => buildReadingPaperModel(payload), [payload]);

  const gradableItems = useMemo(
    () => payload.items.filter((item) => item.itemKind === "question" || item.itemKind === "self_check"),
    [payload.items],
  );

  const questionNumberByItemId = useMemo(
    () => new Map(gradableItems.map((item, idx) => [item.id, idx + 1])),
    [gradableItems],
  );

  const activePart = useMemo(
    () => payload.parts.find((part) => part.id === activePartId) ?? payload.parts[0],
    [payload.parts, activePartId],
  );

  const partQuestions = useMemo(
    () =>
      gradableItems.filter((item) => item.partId === activePart?.id),
    [gradableItems, activePart?.id],
  );

  const numberedMatchingQuestions = useMemo(
    () =>
      partQuestions.filter((item) => item.content.kind === "matching").map((item) => ({
        itemId: item.id,
        questionNumber: questionNumberByItemId.get(item.id) ?? 0,
      })),
    [partQuestions, questionNumberByItemId],
  );

  const enforceUniqueActivePart = useMemo(
    () => {
      if (!activePart) return false;
      if (payload.exerciseType === "listening_test") return activePart.metadata?.uniqueOptions === true;
      return isUniqueOptionReadingPart(payload, activePart);
    },
    [payload, activePart],
  );

  const activeAttempt = viewState.view === "active" ? viewState.attempt : null;

  const clearAutosaveTimer = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  const applyConflictRecovery = useCallback(
    (answers: Record<string, SavedTestResponse>, error: string) => {
      touchedItemIdsRef.current = new Set(Object.keys(answers));
      savedRef.current = { ...answers };
      responsesRef.current = answers;
      setResponses(answers);
      setActionError(error);
      setSaveStatus("idle");
    },
    [],
  );

  const [syncCoordinator] = useState(() => createTimedSyncCoordinator());

  const resetToSetup = useCallback(
    () => {
      syncCoordinator.bumpSession();
      clearAutosaveTimer();
      announcedMilestoneRef.current = null;
      touchedItemIdsRef.current = new Set();
      savedRef.current = {};
      responsesRef.current = {};
      clockOffsetMsRef.current = 0;
      setAnnouncement(null);
      setResponses({});
      setSaveStatus("idle");
      setActionError(null);
      setDeadlineCheckFailed(false);
      setViewState({ view: "setup" });
    },
    [clearAutosaveTimer, syncCoordinator],
  );

  const reloadPaper = useCallback(() => {
    clearAutosaveTimer();
    setViewState({ view: "reloading" });
    window.location.reload();
  }, [clearAutosaveTimer]);

  useEffect(() => {
    syncCoordinator.setDeps({
      getEditRevision: () => editRevisionRef.current,
      getPayloadEntries: () => payload.exerciseType === "reading_test"
        ? readingChanges(responsesRef.current, savedRef.current)
        : toResponsePayload(responsesRef.current, touchedItemIdsRef.current),
      onSaved: (entries) => {
        for (const { exerciseItemId, optionId, text } of entries) {
          savedRef.current[exerciseItemId] = { optionId, text };
        }
      },
      clearAutosaveTimer,
      save: saveTimedTestAnswersAction,
      finalize: (input) => finalizeTimedTestAction({
        ...input,
        reviewedAnswers: payload.exerciseType === "reading_test" && input.reason === "manual"
          ? toResponsePayload(responsesRef.current)
          : undefined,
      }),
      onSaveStatus: setSaveStatus,
      onSubmittingChange: setSubmitting,
      onActionError: setActionError,
      onConflict: applyConflictRecovery,
      onSuperseded: reloadPaper,
      onDeadlineCheckError: setDeadlineCheckFailed,
      onLocked: (answers) => {
        touchedItemIdsRef.current = new Set(Object.keys(answers));
        savedRef.current = { ...answers };
        responsesRef.current = answers;
        setResponses(answers);
        setAnnouncement(null);
        setActionError(null);
        setViewState((state) => state.view === "active"
          ? { view: "active", attempt: { ...state.attempt, expired: true, answers } }
          : state);
      },
      onResult: (result) => {
        if (result.digitalReading) saveReadingViewState(result.attemptId, null);
        setViewState({ view: "result", result });
      },
    });
  }, [applyConflictRecovery, clearAutosaveTimer, payload.exerciseType, reloadPaper, syncCoordinator]);

  // Sync remaining timer against server deadline across reloads, background tabs, and client clock skew.
  useEffect(() => {
    if (!activeAttempt?.expiresAt || activeAttempt.expired) return;
    const deadlineMs = Date.parse(activeAttempt.expiresAt);
    if (Number.isNaN(deadlineMs)) return;

    clockOffsetMsRef.current = computeServerClockOffsetMs(activeAttempt.serverNow, Date.now());

    let lastDeadlineCheck = -Infinity;
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      const current = readServerClockMs(clockOffsetMsRef.current);
      setNowMs(current);
      const remainingSec = Math.ceil((deadlineMs - current) / 1000);
      const milestone = resolveTimerMilestoneAnnouncement(remainingSec);
      if (milestone && milestone.milestone !== announcedMilestoneRef.current) {
        announcedMilestoneRef.current = milestone.milestone;
        setAnnouncement(activeAttempt.digitalReading && milestone.milestone === "expired"
          ? null
          : milestone.message);
      }
      if (current >= deadlineMs) {
        if (activeAttempt.digitalReading) {
          clearAutosaveTimer();
          if (current - lastDeadlineCheck >= 3000) {
            lastDeadlineCheck = current;
            void syncCoordinator.checkDeadline(activeAttempt.attemptId);
          }
        } else {
          void syncCoordinator.finalize(activeAttempt.attemptId, "expired");
        }
      }
      const untilDeadline = deadlineMs - current;
      const delay = activeAttempt.digitalReading && untilDeadline > 0 ? Math.min(500, untilDeadline) : 500;
      timer = window.setTimeout(tick, delay);
    };

    tick();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeAttempt, clearAutosaveTimer, syncCoordinator]);

  useEffect(() => {
    return () => {
      syncCoordinator.bumpSession();
      clearAutosaveTimer();
    };
  }, [clearAutosaveTimer, syncCoordinator]);

  function scheduleAutosave(attemptId: string) {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      flushAutosave(attemptId);
    }, 350);
  }

  function checkDigitalCutoff() {
    if (!activeAttempt?.digitalReading) return false;
    if (activeAttempt.expired) return true;
    if (!activeAttempt.expiresAt) return false;
    const current = readServerClockMs(clockOffsetMsRef.current);
    if (!(current >= Date.parse(activeAttempt.expiresAt))) return false;
    setNowMs(current);
    void syncCoordinator.checkDeadline(activeAttempt.attemptId);
    return true;
  }

  function updateAnswer(itemId: string, nextValue: SavedTestResponse) {
    if (checkDigitalCutoff()) return;
    editRevisionRef.current += 1;
    touchedItemIdsRef.current.add(itemId);
    setActionError(null);
    setResponses((prev) => {
      const updated = { ...prev, [itemId]: nextValue };
      responsesRef.current = updated;
      return updated;
    });
    if (activeAttempt) {
      setSaveStatus("pending");
      scheduleAutosave(activeAttempt.attemptId);
    }
  }

  function flushAutosave(attemptId: string) {
    clearAutosaveTimer();
    if (checkDigitalCutoff()) return;
    void syncCoordinator.persist(attemptId);
  }

  function handleSelectPart(nextPartId: string) {
    if (nextPartId === activePartId) return;
    setActivePartId(nextPartId);
    if (activeAttempt) {
      flushAutosave(activeAttempt.attemptId);
    }
  }

  async function handleStartTest(chosenDuration: number | null) {
    syncCoordinator.bumpSession();
    announcedMilestoneRef.current = null;
    setAnnouncement(null);
    setActionError(null);
    setDeadlineCheckFailed(false);
    const started = await startTimedTestAction({
      expectedRevision: paperRevision,
      exerciseId: payload.exerciseId,
      assignmentId,
      durationMinutes: chosenDuration,
    });
    if (!started.ok) {
      if (started.superseded) {
        reloadPaper();
        return;
      }
      return started.error;
    }
    if (started.state.status === "expired_finalized") {
      syncCoordinator.bumpSession();
      setViewState({ view: "result", result: started.state.result });
      return;
    }
    if (started.state.status === "active") {
      syncCoordinator.bumpSession();
      clockOffsetMsRef.current = computeServerClockOffsetMs(
        started.state.attempt.serverNow,
        Date.now(),
      );
      touchedItemIdsRef.current = new Set(Object.keys(started.state.attempt.answers));
      setResponses(started.state.attempt.answers);
      savedRef.current = { ...started.state.attempt.answers };
      responsesRef.current = started.state.attempt.answers;
      setActivePartId(payload.parts[0]?.id ?? "");
      setSaveStatus("idle");
      setNowMs(Date.parse(started.state.attempt.serverNow));
      setViewState({ view: "active", attempt: started.state.attempt });
    }
  }

  if (viewState.view === "reloading") {
    return <p role="status">Loading the latest test…</p>;
  }

  if (viewState.view === "setup") {
    return (
      <TestLaunchPanel
        payload={payload}
        initialNotice={initialState.status === "setup" ? initialState.notice : undefined}
        previousReviewAttemptId={previousReviewAttemptId}
        digitalStart={digitalStart}
        onStart={handleStartTest}
      />
    );
  }

  if (viewState.view === "result") {
    const { result } = viewState;
    if (result.digitalReading && readingModel) {
      return <PaperResult title={readingModel.title} rows={groupReadingScores(readingModel, result)} result={result} onRetry={resetToSetup} />;
    }
    const itemById = new Map(gradableItems.map((item, idx) => [item.id, { item, num: idx + 1 }]));

    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>

        <section className="rounded-xl border bg-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                {result.finalizationReason === "expired"
                  ? "Time expired — finalized from saved answers"
                  : "Test submitted"}
              </p>
              <h1 className="text-2xl font-semibold">{payload.title}</h1>
            </div>
            <div className="text-right">
              <p className="text-3xl font-semibold tabular-nums">
                {result.score} / {result.maxScore}
              </p>
              <p className="text-xs text-muted-foreground">
                Answered: {result.answeredCount} · Unanswered: {result.unansweredCount}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <Link
              href={`/history/${result.attemptId}`}
              className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              View latest result
            </Link>
            <Button
              type="button"
              variant="outline"
              onClick={resetToSetup}
            >
              Start a new test
            </Button>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Question breakdown</h2>
          {result.items.map((graded) => {
            const info = itemById.get(graded.exerciseItemId);
            const unanswered =
              graded.feedback.mode === "exact_option"
                ? graded.feedback.selectedOptionId === null
                : graded.feedback.responseText.trim().length === 0;
            const statusText = unanswered
              ? "Unanswered"
              : graded.isCorrect
                ? "Correct"
                : "Incorrect";
            const stem =
              info?.item.content.kind === "single_choice" ||
              info?.item.content.kind === "matching" ||
              info?.item.content.kind === "short_text"
                ? info.item.content.stem
                : `Question ${info?.num ?? ""}`;

            return (
              <article key={graded.exerciseItemId} className="rounded-xl border bg-card p-4 space-y-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    Q{info?.num ?? "?"}. {stem}
                  </p>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      graded.isCorrect
                        ? "bg-primary/10 text-primary"
                        : unanswered
                          ? "bg-muted text-muted-foreground"
                          : "bg-destructive/10 text-destructive"
                    }`}
                  >
                    {statusText}
                  </span>
                </div>

                {graded.feedback.mode === "exact_option" && (
                  <p className="text-xs text-muted-foreground">
                    Your choice: {graded.feedback.selectedOptionId ?? "Unanswered"} · Correct option:{" "}
                    {graded.feedback.correctOptionId}
                    {graded.feedback.explanation ? ` — ${graded.feedback.explanation}` : ""}
                  </p>
                )}

                {graded.feedback.mode === "normalized_text" && (
                  <p className="text-xs text-muted-foreground">
                    Your response: {graded.feedback.responseText.trim() || "Unanswered"} · Accepted:{" "}
                    {graded.feedback.acceptedAnswers.join(" / ")}
                    {graded.feedback.explanation ? ` — ${graded.feedback.explanation}` : ""}
                  </p>
                )}
              </article>
            );
          })}
        </section>
      </div>
    );
  }

  const remainingMs = activeAttempt?.expiresAt
    ? Math.max(0, Date.parse(activeAttempt.expiresAt) - nowMs)
    : null;

  if (exerciseType === "reading_test" && readingModel !== null && activeAttempt) {
    const attemptId = activeAttempt.attemptId;
    const workspaceProps = {
      attemptId,
      model: readingModel,
      responses,
      saveStatus,
      actionError,
      announcement,
      remainingMs: activeAttempt.expired ? 0 : remainingMs,
      submitting,
      onUpdateAnswer: updateAnswer,
      onFlushSave: () => flushAutosave(attemptId),
      onRetrySave: () => flushAutosave(attemptId),
      onSubmit: () => {
        if (activeAttempt.expired || !checkDigitalCutoff()) {
          void syncCoordinator.finalize(attemptId, "manual");
        }
      },
    };
    if (!activeAttempt.digitalReading) return <ReadingPaperWorkspace key={attemptId} {...workspaceProps} />;
    return (
      <DigitalReadingWorkspace
        key={attemptId}
        {...workspaceProps}
        learnerName={learnerName}
        expired={Boolean(activeAttempt.expired)}
        checkingDeadline={remainingMs === 0 && !activeAttempt.expired}
        deadlineCheckFailed={deadlineCheckFailed}
        onRetryDeadlineCheck={() => void syncCoordinator.checkDeadline(attemptId)}
      />
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold">{payload.title}</h1>
          <p className="text-xs text-muted-foreground">
            {saveStatus === "pending" || saveStatus === "saving"
              ? "Saving…"
              : saveStatus === "saved"
                ? "Answers saved"
                : saveStatus === "error"
                  ? "Auto-save failed — answers stay queued locally"
                  : "Answers auto-save when switching parts"}
          </p>
          {saveStatus === "error" && activeAttempt && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => flushAutosave(activeAttempt.attemptId)}
            >
              Retry save
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {remainingMs !== null ? (
            <div
              aria-label="Time remaining"
              aria-live="off"
              className="rounded-lg border bg-background px-3 py-1.5 text-sm font-semibold tabular-nums"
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
            disabled={submitting}
            onClick={() => {
              if (activeAttempt) {
                void syncCoordinator.finalize(activeAttempt.attemptId, "manual");
              }
            }}
          >
            {submitting ? "Submitting…" : "Submit test"}
          </Button>
        </div>
      </div>

      {announcement && (
        <p role="status" className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-medium">
          {announcement}
        </p>
      )}

      {actionError && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {actionError}
        </p>
      )}

      <nav aria-label="Test parts" className="flex flex-wrap gap-2">
        {payload.parts.map((part) => {
          const partItems = gradableItems.filter((item) => item.partId === part.id);
          const answeredInPart = partItems.filter(
            (item) => responses[item.id]?.optionId?.trim() || responses[item.id]?.text?.trim(),
          ).length;
          const isCurrent = part.id === activePart?.id;
          return (
            <Button
              key={part.id}
              type="button"
              size="sm"
              variant={isCurrent ? "default" : "outline"}
              aria-current={isCurrent ? "step" : undefined}
              onClick={() => handleSelectPart(part.id)}
            >
              {part.title} ({answeredInPart}/{partItems.length})
            </Button>
          );
        })}
      </nav>

      {activePart && (
        <section className="space-y-6 rounded-xl border bg-card p-6">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold">{activePart.title}</h2>
            {activePart.instructions && (
              <p className="text-sm text-muted-foreground">{activePart.instructions}</p>
            )}
          </div>

          {exerciseType === "listening_test" && activePart.audio && (
            <PartAudioPlayer
              key={activePart.id}
              partTitle={activePart.title}
              asset={activePart.audio}
              disabled={submitting}
              onRenewUrl={renewPartMediaUrlAction}
            />
          )}

          <PartStimulusView part={activePart} />

          <div className="space-y-4">
            {partQuestions.map((item) => {
              const globalNum = gradableItems.findIndex((candidate) => candidate.id === item.id) + 1;

              if (item.content.kind === "single_choice") {
                const selected = responses[item.id]?.optionId ?? "";
                const hasPictureChoices = item.content.options.some(
                  (opt) => Boolean(item.optionImages[opt.id] ?? opt.imageObjectKey),
                );
                return (
                  <fieldset key={item.id} className="rounded-xl border bg-background p-4 space-y-3">
                    <legend className="px-1 text-sm font-medium">
                      Q{globalNum}. {item.content.stem}
                    </legend>
                    <div
                      className={
                        hasPictureChoices
                          ? "grid grid-cols-1 gap-3 sm:grid-cols-3"
                          : "space-y-2"
                      }
                    >
                      {item.content.options.map((option) => {
                        const imgAsset = item.optionImages[option.id];
                        return (
                          <label
                            key={option.id}
                            className={`flex gap-3 rounded-lg border p-3 text-sm cursor-pointer hover:bg-muted/40 ${
                              hasPictureChoices ? "flex-col items-start" : "items-center"
                            } ${selected === option.id ? "border-primary bg-primary/5" : ""}`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="radio"
                                name={`q-${item.id}`}
                                value={option.id}
                                checked={selected === option.id}
                                disabled={submitting}
                                onChange={() => updateAnswer(item.id, { optionId: option.id })}
                              />
                              <span>
                                <strong className="font-semibold">{option.label}.</strong>
                                {option.text ? ` ${option.text}` : ""}
                              </span>
                            </div>
                            {imgAsset && (
                              // Presigned R2 object URL expires every 5 minutes.
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={imgAsset.url}
                                alt={option.imageAlt ?? imgAsset.altText ?? `Option ${option.label}`}
                                className="h-32 w-full rounded object-contain bg-card"
                              />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              }

              if (item.content.kind === "matching") {
                const options =
                  item.content.options ??
                  (activePart.stimulus.kind === "option_bank" ? activePart.stimulus.options : []);
                const selected = responses[item.id]?.optionId ?? "";
                return (
                  <div key={item.id} className="rounded-xl border bg-background p-4 space-y-2">
                    <label className="block space-y-2 text-sm">
                      <span className="font-medium">
                        Q{globalNum}. {item.content.stem}
                      </span>
                      <select
                        value={selected}
                        disabled={submitting}
                        onChange={(event) =>
                          updateAnswer(
                            item.id,
                            event.target.value ? { optionId: event.target.value } : {},
                          )
                        }
                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                      >
                        <option value="">Select matching option…</option>
                        {options.map((opt) => {
                          const ownerNum = enforceUniqueActivePart
                            ? getOtherOptionOwner(opt.id, item.id, numberedMatchingQuestions, responses)
                            : null;
                          const disabledByUnique = ownerNum !== null && selected !== opt.id;
                          return (
                            <option key={opt.id} value={opt.id} disabled={disabledByUnique}>
                              {opt.label}
                              {opt.text ? ` — ${opt.text.slice(0, 90)}` : ""}
                              {disabledByUnique ? ` (Used in Q${ownerNum})` : ""}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  </div>
                );
              }

              if (item.content.kind === "short_text") {
                const value = responses[item.id]?.text ?? "";
                return (
                  <div key={item.id} className="rounded-xl border bg-background p-4 space-y-2">
                    <label className="block space-y-2 text-sm">
                      <span className="font-medium">
                        Q{globalNum}. {item.content.stem}
                      </span>
                      <input
                        type="text"
                        value={value}
                        disabled={submitting}
                        onChange={(event) => updateAnswer(item.id, { text: event.target.value })}
                        placeholder={item.content.placeholder ?? "Type your answer…"}
                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                      />
                    </label>
                    {item.content.maxWords && (
                      <p className="text-xs text-muted-foreground">
                        Write up to {item.content.maxWords}{" "}
                        {item.content.maxWords === 1 ? "word" : "words"}.
                      </p>
                    )}
                  </div>
                );
              }

              return null;
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="flex items-center gap-2">
              {(() => {
                const idx = payload.parts.findIndex((p) => p.id === activePart.id);
                const prevPart = idx > 0 ? payload.parts[idx - 1] : null;
                const nextPart = idx >= 0 && idx < payload.parts.length - 1 ? payload.parts[idx + 1] : null;
                return (
                  <>
                    {prevPart && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleSelectPart(prevPart.id)}
                      >
                        ← Previous part
                      </Button>
                    )}
                    {nextPart && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleSelectPart(nextPart.id)}
                      >
                        Next part →
                      </Button>
                    )}
                  </>
                );
              })()}
            </div>

            <Button
              type="button"
              disabled={submitting}
              onClick={() => {
                if (activeAttempt) {
                  void syncCoordinator.finalize(activeAttempt.attemptId, "manual");
                }
              }}
            >
              {submitting ? "Submitting…" : "Submit test"}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
