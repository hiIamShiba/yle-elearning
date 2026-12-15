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
  MIN_TEST_DURATION_MINUTES,
  resolveDefaultDurationMinutes,
  resolveMaxDurationMinutes,
  resolveTimerMilestoneAnnouncement,
  validateTestDurationMinutes,
  type TimerMilestone,
} from "@/features/exercises/test-runner/constants";
import { ReadingPaperWorkspace } from "@/features/exercises/reading/ReadingPaperWorkspace";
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

function toResponsePayload(
  responses: Record<string, SavedTestResponse>,
  touchedItemIds?: ReadonlySet<string>,
) {
  return Object.entries(responses)
    .filter(
      ([itemId, value]) =>
        value.optionId !== undefined ||
        value.text !== undefined ||
        Boolean(touchedItemIds?.has(itemId)),
    )
    .map(([exerciseItemId, value]) => ({
      exerciseItemId,
      ...(value.optionId !== undefined ? { optionId: value.optionId } : {}),
      ...(value.text !== undefined ? { text: value.text } : {}),
    }));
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
  payload,
  initialState,
  assignmentId = null,
  previousReviewAttemptId = null,
}: TimedTestRunnerProps) {
  const exerciseType =
    payload.exerciseType === "listening_test" ? "listening_test" : "reading_test";
  const maxDurationMinutes = resolveMaxDurationMinutes(payload.settings);
  const defaultDurationMinutes = resolveDefaultDurationMinutes(exerciseType, payload.settings);

  const [viewState, setViewState] = useState<RunnerViewState>(() => {
    if (initialState.status === "active") {
      return { view: "active", attempt: initialState.attempt };
    }
    if (initialState.status === "expired_finalized") {
      return { view: "result", result: initialState.result };
    }
    return { view: "setup" };
  });

  const [timingMode, setTimingMode] = useState<"timed" | "untimed">("timed");
  const [durationInput, setDurationInput] = useState<string>(String(defaultDurationMinutes));
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupNotice, setSetupNotice] = useState<string | null>(() =>
    initialState.status === "setup" ? (initialState.notice ?? null) : null,
  );
  const [starting, setStarting] = useState(false);

  const [activePartId, setActivePartId] = useState<string>(payload.parts[0]?.id ?? "");
  const [responses, setResponses] = useState<Record<string, SavedTestResponse>>(() =>
    initialState.status === "active" ? initialState.attempt.answers : {},
  );
  const [saveStatus, setSaveStatus] = useState<TimedSaveStatus>("idle");
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
      responsesRef.current = {};
      clockOffsetMsRef.current = 0;
      setAnnouncement(null);
      setResponses({});
      setSaveStatus("idle");
      setActionError(null);
      setSetupError(null);
      setSetupNotice(null);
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
      getPayloadEntries: () => toResponsePayload(responsesRef.current, touchedItemIdsRef.current),
      clearAutosaveTimer,
      save: saveTimedTestAnswersAction,
      finalize: finalizeTimedTestAction,
      onSaveStatus: setSaveStatus,
      onSubmittingChange: setSubmitting,
      onActionError: setActionError,
      onConflict: applyConflictRecovery,
      onSuperseded: reloadPaper,
      onResult: (result) => setViewState({ view: "result", result }),
    });
  }, [applyConflictRecovery, clearAutosaveTimer, reloadPaper, syncCoordinator]);

  // Sync remaining timer against server deadline across reloads, background tabs, and client clock skew.
  useEffect(() => {
    if (!activeAttempt?.expiresAt) return;
    const deadlineMs = Date.parse(activeAttempt.expiresAt);
    if (Number.isNaN(deadlineMs)) return;

    clockOffsetMsRef.current = computeServerClockOffsetMs(activeAttempt.serverNow, Date.now());

    const tick = () => {
      const current = Date.now() + clockOffsetMsRef.current;
      setNowMs(current);
      const remainingSec = Math.ceil((deadlineMs - current) / 1000);
      const milestone = resolveTimerMilestoneAnnouncement(remainingSec);
      if (milestone && milestone.milestone !== announcedMilestoneRef.current) {
        announcedMilestoneRef.current = milestone.milestone;
        setAnnouncement(milestone.message);
      }
      if (current >= deadlineMs) {
        void syncCoordinator.finalize(activeAttempt.attemptId, "expired");
      }
    };

    tick();
    const interval = window.setInterval(tick, 500);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeAttempt?.attemptId, activeAttempt?.expiresAt, activeAttempt?.serverNow, syncCoordinator]);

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
      void syncCoordinator.persist(attemptId);
    }, 350);
  }

  function updateAnswer(itemId: string, nextValue: SavedTestResponse) {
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
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    void syncCoordinator.persist(attemptId);
  }

  function handleSelectPart(nextPartId: string) {
    if (nextPartId === activePartId) return;
    setActivePartId(nextPartId);
    if (activeAttempt) {
      flushAutosave(activeAttempt.attemptId);
    }
  }

  async function handleStartTest(event: React.FormEvent) {
    event.preventDefault();
    setSetupError(null);
    setSetupNotice(null);

    let chosenDuration: number | null = null;
    if (timingMode === "timed") {
      const numeric = Number(durationInput.trim());
      if (!durationInput.trim() || !/^\d+$/.test(durationInput.trim())) {
        setSetupError("Enter a whole number of minutes.");
        return;
      }
      const checked = validateTestDurationMinutes(numeric, maxDurationMinutes);
      if (!checked.ok) {
        setSetupError(checked.error);
        return;
      }
      chosenDuration = checked.durationMinutes;
    }

    setStarting(true);
    syncCoordinator.bumpSession();
    announcedMilestoneRef.current = null;
    setAnnouncement(null);
    setActionError(null);
    try {
      const started = await startTimedTestAction({
        expectedRevision: paperRevision,
        exerciseId: payload.exerciseId,
        assignmentId,
        durationMinutes: chosenDuration,
      });
      if (!started.ok) {
        if (started.superseded) return reloadPaper();
        setSetupError(started.error);
        return;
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
        responsesRef.current = started.state.attempt.answers;
        setActivePartId(payload.parts[0]?.id ?? "");
        setSaveStatus("idle");
        setNowMs(Date.parse(started.state.attempt.serverNow));
        setViewState({ view: "active", attempt: started.state.attempt });
      }
    } finally {
      setStarting(false);
    }
  }

  if (viewState.view === "reloading") {
    return <p role="status">Loading the latest test…</p>;
  }

  if (viewState.view === "setup") {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>

        <section className="rounded-xl border bg-card p-6 space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              {exerciseType === "listening_test" ? "Listening paper" : "Reading paper"}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
            {payload.instructions && (
              <p className="text-sm text-muted-foreground">{payload.instructions}</p>
            )}
            {previousReviewAttemptId && (
              <Link
                href={`/history/${previousReviewAttemptId}`}
                className="inline-block text-xs font-medium text-primary underline underline-offset-4"
              >
                View latest result
              </Link>
            )}
          </div>

          <div className="rounded-lg border bg-background p-4 space-y-2">
            <p className="text-sm font-semibold">
              Paper overview · {payload.parts.length} parts · {gradableItems.length} questions
            </p>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {payload.parts.map((part) => {
                const count = gradableItems.filter((item) => item.partId === part.id).length;
                return (
                  <li key={part.id} className="flex items-center justify-between gap-4">
                    <span>{part.title}</span>
                    <span className="tabular-nums">{count} Qs</span>
                  </li>
                );
              })}
            </ul>
          </div>

          <form onSubmit={handleStartTest} noValidate className="space-y-4">
            <fieldset className="space-y-3 rounded-lg border bg-background p-4">
              <legend className="px-1 text-sm font-semibold">Timer settings</legend>

              <label className="flex items-center gap-3 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="timing-mode"
                  checked={timingMode === "timed"}
                  onChange={() => {
                    setTimingMode("timed");
                    setSetupError(null);
                  }}
                />
                <span>Timed test (clock starts when you click Start test)</span>
              </label>

              {timingMode === "timed" && (
                <div className="pl-7 space-y-1">
                  <label htmlFor="duration-minutes" className="block text-xs font-medium text-muted-foreground">
                    Duration in minutes ({MIN_TEST_DURATION_MINUTES}–{maxDurationMinutes})
                  </label>
                  <input
                    id="duration-minutes"
                    type="number"
                    min={MIN_TEST_DURATION_MINUTES}
                    max={maxDurationMinutes}
                    step={1}
                    value={durationInput}
                    onChange={(event) => {
                      setDurationInput(event.target.value);
                      setSetupError(null);
                    }}
                    className="w-36 rounded-lg border border-input bg-card px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              )}

              <label className="flex items-center gap-3 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="timing-mode"
                  checked={timingMode === "untimed"}
                  onChange={() => {
                    setTimingMode("untimed");
                    setSetupError(null);
                  }}
                />
                <span>Untimed practice (no countdown; submit whenever you are ready)</span>
              </label>
            </fieldset>

            {setupNotice && (
              <p
                role="status"
                className="rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm text-foreground"
              >
                {setupNotice}
              </p>
            )}

            {setupError && (
              <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {setupError}
              </p>
            )}

            <Button type="submit" disabled={starting}>
              {starting ? "Starting…" : "Start test"}
            </Button>
          </form>
        </section>
      </div>
    );
  }

  if (viewState.view === "result") {
    const { result } = viewState;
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
    return (
      <ReadingPaperWorkspace
        key={activeAttempt.attemptId}
        attemptId={activeAttempt.attemptId}
        model={readingModel}
        responses={responses}
        saveStatus={saveStatus}
        actionError={actionError}
        announcement={announcement}
        remainingMs={remainingMs}
        submitting={submitting}
        onUpdateAnswer={updateAnswer}
        onFlushSave={() => flushAutosave(activeAttempt.attemptId)}
        onRetrySave={() => flushAutosave(activeAttempt.attemptId)}
        onSubmit={() => void syncCoordinator.finalize(activeAttempt.attemptId, "manual")}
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
