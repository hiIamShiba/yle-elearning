"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  lockListeningAttemptAction,
  prepareDigitalListeningAttemptAction,
  renewListeningMediaUrlAction,
  saveListeningCheckpointAction,
} from "@/features/exercises/listening/actions";
import {
  clearLocalListeningRecovery,
  loadLocalListeningRecovery,
  reconcileListeningRecovery,
  saveLocalListeningRecovery,
} from "@/features/exercises/listening/local-recovery";
import {
  LISTENING_EARLY_FINISH_MESSAGE,
  ListeningPaperWorkspace,
} from "@/features/exercises/listening/ListeningPaperWorkspace";
import { resolvePlaybackStatusLabel } from "@/features/exercises/listening/playback-engine";
import { isListeningItemAnswered } from "@/features/exercises/listening/presentation";
import { useListeningPlayback } from "@/features/exercises/listening/useListeningPlayback";
import type {
  ListeningCheckpoint,
  ListeningPaperModel,
  ListeningPhase,
} from "@/features/exercises/listening/types";
import { finalizeTimedTestAction, saveTimedTestAnswersAction } from "@/features/exercises/test-runner/actions";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";
import { PaperConfirmation } from "@/features/exercises/test-runner/PaperConfirmation";
import { PaperResult } from "@/features/exercises/test-runner/PaperResult";
import type {
  ActiveTimedAttempt,
  FinalizedTimedTestResult,
  SavedTestResponse,
} from "@/features/exercises/test-runner/types";

const AUTOSAVE_DEBOUNCE_MS = 350;

function generateOwnerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function toEntries(
  responses: Readonly<Record<string, SavedTestResponse>>,
  touchedItemIds?: ReadonlySet<string>,
) {
  return Object.entries(responses)
    .filter(
      ([itemId, value]) =>
        value.optionId !== undefined || value.text !== undefined || Boolean(touchedItemIds?.has(itemId)),
    )
    .map(([exerciseItemId, value]) => ({
      exerciseItemId,
      ...(value.optionId !== undefined ? { optionId: value.optionId } : {}),
      ...(value.text !== undefined ? { text: value.text } : {}),
    }));
}

function ListeningSessionView({
  userId,
  learnerLabel,
  paperRevision,
  model,
  attempt,
  ownerId,
  onReloadPage,
}: {
  userId: string;
  learnerLabel: string;
  paperRevision: number;
  model: ListeningPaperModel;
  attempt: ActiveTimedAttempt;
  ownerId: string;
  onReloadPage: () => void;
}) {
  const validItemIds = useMemo(() => new Set(model.itemOrder), [model.itemOrder]);
  const initialServerCheckpoint = useMemo<ListeningCheckpoint>(
    () =>
      attempt.listeningCheckpoint ?? {
        attemptId: attempt.attemptId,
        paperRevision,
        mediaSequence: model.mediaSequence,
        checkpointRevision: 1,
        phase: "waiting_play",
        trackIndex: 0,
        mediaAssetId: model.tracks[0].mediaAssetId,
        offsetMs: 0,
        currentItemId: model.itemOrder[0] ?? null,
        bookmarkedItemIds: [],
        volume: 1,
        activeOwnerId: ownerId,
        lastAnswerRevision: 0,
        lockedAt: null,
        updatedAt: attempt.serverNow,
      },
    [attempt, model, ownerId, paperRevision],
  );

  const reconciled = useMemo(() => {
    const localCopy = loadLocalListeningRecovery(userId, attempt.attemptId);
    return reconcileListeningRecovery({
      userId,
      attemptId: attempt.attemptId,
      paperRevision,
      mediaSequence: model.mediaSequence,
      serverCheckpoint: initialServerCheckpoint,
      serverAnswers: attempt.answers,
      localCopy,
      validItemIds,
    });
  }, [attempt.answers, attempt.attemptId, initialServerCheckpoint, model.mediaSequence, paperRevision, userId, validItemIds]);

  const [responses, setResponses] = useState<Record<string, SavedTestResponse>>(reconciled.answers);
  const [currentItemId, setCurrentItemId] = useState<string>(
    reconciled.currentItemId ?? model.itemOrder[0]!,
  );
  const [lastVisitedByPart, setLastVisitedByPart] = useState<Record<string, string>>({});
  const [bookmarkedItemIds, setBookmarkedItemIds] = useState<string[]>(reconciled.bookmarkedItemIds);
  const [saveStatus, setSaveStatus] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  const [waitNotice, setWaitNotice] = useState<string | null>(null);
  const [staleOwnerNotice, setStaleOwnerNotice] = useState(false);
  const [focusRequestSeq, setFocusRequestSeq] = useState(0);
  const [scrollRequestSeq, setScrollRequestSeq] = useState(0);

  const [isLocked, setIsLocked] = useState(reconciled.phase === "locked");
  const [locking, setLocking] = useState(Boolean(reconciled.pendingLock && initialServerCheckpoint.phase !== "locked"));
  const [lockError, setLockError] = useState<string | null>(null);
  const [pendingLock, setPendingLock] = useState(reconciled.pendingLock);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<FinalizedTimedTestResult | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const responsesRef = useRef<Record<string, SavedTestResponse>>(reconciled.answers);
  const touchedItemIdsRef = useRef<Set<string>>(new Set(Object.keys(reconciled.answers)));
  const currentItemIdRef = useRef<string>(reconciled.currentItemId ?? model.itemOrder[0]!);
  const bookmarksRef = useRef<string[]>(reconciled.bookmarkedItemIds);
  const checkpointRevRef = useRef<number>(initialServerCheckpoint.checkpointRevision);
  const answerRevRef = useRef<number>(reconciled.pendingAnswerRevision);
  const autosaveTimerRef = useRef<number | null>(null);
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const checkpointInFlightRef = useRef(false);
  const pendingCheckpointRef = useRef<{
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    mediaAssetId: string;
    offsetMs: number;
    volume: number;
    claimOwnership?: boolean;
  } | null>(null);
  const lockedRef = useRef(reconciled.phase === "locked");
  const pendingLockRef = useRef(reconciled.pendingLock);
  const claimOwnershipNextRef = useRef(true);
  const playbackSnapshotRef = useRef<{
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    mediaAssetId: string;
    offsetMs: number;
    volume: number;
  }>({
    phase: reconciled.phase === "locked" ? "interrupted" : reconciled.phase,
    trackIndex: reconciled.trackIndex,
    mediaAssetId: reconciled.mediaAssetId,
    offsetMs: reconciled.offsetMs,
    volume: reconciled.volume,
  });

  const persistLocalSnapshot = useCallback(
    (snapshot: {
      phase: ListeningPhase;
      trackIndex: number;
      mediaAssetId: string;
      offsetMs: number;
      volume: number;
      pendingLock?: typeof pendingLockRef.current;
    }) => {
      saveLocalListeningRecovery({
        version: 1,
        userId,
        attemptId: attempt.attemptId,
        paperRevision,
        mediaSequence: model.mediaSequence,
        phase: snapshot.phase,
        trackIndex: snapshot.trackIndex,
        mediaAssetId: snapshot.mediaAssetId,
        offsetMs: snapshot.offsetMs,
        currentItemId: currentItemIdRef.current,
        bookmarkedItemIds: bookmarksRef.current,
        volume: snapshot.volume,
        pendingAnswerRevision: answerRevRef.current,
        pendingAnswers: responsesRef.current,
        pendingLock: snapshot.pendingLock ?? pendingLockRef.current,
        updatedAt: new Date().toISOString(),
      });
    },
    [attempt.attemptId, model.mediaSequence, paperRevision, userId],
  );

  const flushCheckpoint = useCallback(
    async (snapshot: {
      phase: Exclude<ListeningPhase, "locked">;
      trackIndex: number;
      mediaAssetId: string;
      offsetMs: number;
      volume: number;
      claimOwnership?: boolean;
    }) => {
      if (lockedRef.current) return;
      persistLocalSnapshot(snapshot);
      if (checkpointInFlightRef.current) {
        pendingCheckpointRef.current = snapshot;
        return;
      }

      checkpointInFlightRef.current = true;
      try {
        const claim = snapshot.claimOwnership ?? claimOwnershipNextRef.current;
        const res = await saveListeningCheckpointAction({
          attemptId: attempt.attemptId,
          ownerId,
          claimOwnership: claim,
          expectedCheckpointRevision: checkpointRevRef.current,
          paperRevision,
          phase: snapshot.phase,
          trackIndex: snapshot.trackIndex,
          mediaAssetId: snapshot.mediaAssetId,
          offsetMs: Math.round(snapshot.offsetMs),
          currentItemId: currentItemIdRef.current,
          bookmarkedItemIds: bookmarksRef.current,
          volume: snapshot.volume,
          answerRevision: answerRevRef.current,
          answers: toEntries(responsesRef.current, touchedItemIdsRef.current),
        });

        claimOwnershipNextRef.current = false;

        if (!res.ok) {
          if (res.reason === "stale_owner") {
            setStaleOwnerNotice(true);
            audioRef.current?.pause();
          } else if (res.reason === "stale_revision") {
            checkpointRevRef.current = res.checkpoint.checkpointRevision;
          } else if (res.reason === "superseded") {
            onReloadPage();
          }
          return;
        }

        if (res.status === "already_finalized") {
          clearLocalListeningRecovery(userId, attempt.attemptId);
          onReloadPage();
          return;
        }

        if (res.status === "locked") {
          lockedRef.current = true;
          setIsLocked(true);
          responsesRef.current = res.answers;
          setResponses(res.answers);
          clearLocalListeningRecovery(userId, attempt.attemptId);
          return;
        }

        checkpointRevRef.current = res.checkpoint.checkpointRevision;
        setStaleOwnerNotice(false);
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      } finally {
        checkpointInFlightRef.current = false;
        const queued = pendingCheckpointRef.current;
        pendingCheckpointRef.current = null;
        if (queued && !lockedRef.current) {
          void flushCheckpoint(queued);
        }
      }
    },
    [attempt.attemptId, onReloadPage, ownerId, paperRevision, persistLocalSnapshot, userId],
  );

  const commitLock = useCallback(
    async (lockPayload: NonNullable<typeof pendingLockRef.current>, claimOwnership = true) => {
      pendingLockRef.current = lockPayload;
      setPendingLock(lockPayload);
      setLocking(true);
      setLockError(null);
      persistLocalSnapshot({
        phase: "locked",
        trackIndex: 3,
        mediaAssetId: lockPayload.mediaAssetId,
        offsetMs: lockPayload.offsetMs,
        volume: playbackSnapshotRef.current.volume,
        pendingLock: lockPayload,
      });

      try {
        // Wait for any in-flight answer autosave so it cannot race after the lock transaction.
        if (saveInFlightRef.current) {
          await saveInFlightRef.current.catch(() => undefined);
        }

        const res = await lockListeningAttemptAction({
          attemptId: attempt.attemptId,
          ownerId,
          claimOwnership,
          mediaAssetId: lockPayload.mediaAssetId,
          offsetMs: lockPayload.offsetMs,
          answerRevision: lockPayload.answerRevision,
          responses: toEntries(lockPayload.responses, new Set(Object.keys(lockPayload.responses))),
        });

        if (!res.ok) {
          if (res.reason === "stale_owner") {
            setLockError("Another tab was active when the recording ended. Retry to confirm your final answers.");
          } else {
            setLockError(res.error);
          }
          return;
        }

        if (res.status === "already_finalized") {
          clearLocalListeningRecovery(userId, attempt.attemptId);
          onReloadPage();
          return;
        }

        pendingLockRef.current = null;
        setPendingLock(null);
        checkpointRevRef.current = res.checkpoint.checkpointRevision;
        responsesRef.current = res.answers;
        setResponses(res.answers);
        clearLocalListeningRecovery(userId, attempt.attemptId);
        setLockError(null);
      } catch {
        setLockError("Could not save your final answers. Check your connection and retry.");
      } finally {
        setLocking(false);
      }
    },
    [attempt.attemptId, onReloadPage, ownerId, persistLocalSnapshot, userId],
  );

  const handleFinalTrackEnded = useCallback(
    (finalOffsetMs: number) => {
      // Synchronously capture the latest answer snapshot and lock editing immediately.
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      lockedRef.current = true;
      setIsLocked(true);

      const snapshotResponses: Record<string, SavedTestResponse> = {};
      for (const itemId of model.itemOrder) {
        const current = responsesRef.current[itemId];
        if (current) {
          snapshotResponses[itemId] = { ...current };
        } else if (touchedItemIdsRef.current.has(itemId)) {
          snapshotResponses[itemId] = {};
        }
      }

      const lockPayload = {
        trackIndex: 3 as const,
        mediaAssetId: model.tracks[3].mediaAssetId,
        offsetMs: finalOffsetMs,
        answerRevision: answerRevRef.current,
        responses: snapshotResponses,
        endedAt: new Date().toISOString(),
      };
      void commitLock(lockPayload, true);
    },
    [commitLock, model.itemOrder, model.tracks],
  );

  const playback = useListeningPlayback({
    audioRef,
    attemptId: attempt.attemptId,
    tracks: model.tracks,
    initialPhase: reconciled.phase,
    initialTrackIndex: reconciled.trackIndex,
    initialOffsetMs: reconciled.offsetMs,
    initialVolume: reconciled.volume,
    isLocked,
    onCheckpointTick: (snapshot) => {
      playbackSnapshotRef.current = snapshot;
      void flushCheckpoint(snapshot);
    },
    onFinalTrackEnded: handleFinalTrackEnded,
  });

  useEffect(() => {
    playbackSnapshotRef.current = {
      phase: playback.phase === "locked" ? "interrupted" : playback.phase,
      trackIndex: playback.trackIndex,
      mediaAssetId: playback.mediaAssetId,
      offsetMs: playback.offsetMs,
      volume: playback.volume,
    };
  }, [playback.mediaAssetId, playback.offsetMs, playback.phase, playback.trackIndex, playback.volume]);

  // If the client finished audio offline before reload, retry the server lock automatically on mount/reconnect.
  useEffect(() => {
    if (!reconciled.pendingLock || initialServerCheckpoint.phase === "locked") return;
    const timer = window.setTimeout(() => {
      void commitLock(reconciled.pendingLock!, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [commitLock, initialServerCheckpoint.phase, reconciled.pendingLock]);

  const flushAnswersNow = useCallback(async () => {
    if (lockedRef.current || staleOwnerNotice) return;
    if (saveInFlightRef.current) return;
    const entries = toEntries(responsesRef.current, touchedItemIdsRef.current);
    if (!entries.length) return;

    setSaveStatus("saving");
    const run = (async () => {
      try {
        const res = await saveTimedTestAnswersAction({
          attemptId: attempt.attemptId,
          responses: entries,
        });
        if (!res.ok) {
          if (res.superseded) {
            onReloadPage();
            return;
          }
          setSaveStatus("error");
          return;
        }
        if (res.status === "locked") {
          lockedRef.current = true;
          setIsLocked(true);
          responsesRef.current = res.answers;
          setResponses(res.answers);
          clearLocalListeningRecovery(userId, attempt.attemptId);
          return;
        }
        if (res.status === "already_finalized") {
          clearLocalListeningRecovery(userId, attempt.attemptId);
          setResult(res.result);
          return;
        }
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      } finally {
        saveInFlightRef.current = null;
      }
    })();

    saveInFlightRef.current = run;
    await run;
  }, [attempt.attemptId, onReloadPage, staleOwnerNotice, userId]);

  // Flush pending local edits if the page reconnected after an offline session.
  useEffect(() => {
    if (!reconciled.hasPendingAnswers || lockedRef.current) return;
    const timer = window.setTimeout(() => {
      void flushCheckpoint(playbackSnapshotRef.current);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [flushCheckpoint, reconciled.hasPendingAnswers]);

  const navigation = useMemo(
    () =>
      buildPaperNavigation(
        model.parts,
        currentItemId,
        lastVisitedByPart,
        bookmarkedItemIds,
        responses,
        isListeningItemAnswered,
      ),
    [bookmarkedItemIds, currentItemId, lastVisitedByPart, model.parts, responses],
  );

  const navigateToItem = useCallback(
    (itemId: string, requestFocus = true) => {
      if (!validItemIds.has(itemId)) return;
      const targetPart = model.parts.find((part) => part.items.some((item) => item.itemId === itemId));
      currentItemIdRef.current = itemId;
      setCurrentItemId(itemId);
      setWaitNotice(null);
      if (targetPart) {
        setLastVisitedByPart((prev) => ({ ...prev, [targetPart.partId]: itemId }));
      }
      if (requestFocus) {
        if (targetPart?.position === 3) setFocusRequestSeq((seq) => seq + 1);
        if (targetPart?.position === 4) setScrollRequestSeq((seq) => seq + 1);
      }
      if (!lockedRef.current) {
        void flushCheckpoint(playbackSnapshotRef.current);
      }
    },
    [flushCheckpoint, model.parts, validItemIds],
  );

  const handleUpdateAnswer = useCallback(
    (itemId: string, nextValue: SavedTestResponse) => {
      if (lockedRef.current || staleOwnerNotice) return;
      touchedItemIdsRef.current.add(itemId);
      const nextResponses = {
        ...responsesRef.current,
        [itemId]: nextValue,
      };
      responsesRef.current = nextResponses;
      answerRevRef.current += 1;
      setResponses(nextResponses);
      setSaveStatus("pending");

      persistLocalSnapshot(playbackSnapshotRef.current);

      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      autosaveTimerRef.current = window.setTimeout(() => {
        autosaveTimerRef.current = null;
        void flushAnswersNow();
      }, AUTOSAVE_DEBOUNCE_MS);
    },
    [flushAnswersNow, persistLocalSnapshot, staleOwnerNotice],
  );

  const handleToggleBookmark = useCallback(
    (itemId: string) => {
      const next = bookmarksRef.current.includes(itemId)
        ? bookmarksRef.current.filter((id) => id !== itemId)
        : [...bookmarksRef.current, itemId];
      bookmarksRef.current = next;
      setBookmarkedItemIds(next);
      if (!lockedRef.current) {
        void flushCheckpoint(playbackSnapshotRef.current);
      }
    },
    [flushCheckpoint],
  );

  const handleSubmit = useCallback(async () => {
    if (submitting || locking || lockError) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await finalizeTimedTestAction({
        attemptId: attempt.attemptId,
        reason: "manual",
      });
      if (!res.ok) {
        setSubmitError(res.error);
        return;
      }
      clearLocalListeningRecovery(userId, attempt.attemptId);
      setResult(res);
    } catch {
      setSubmitError("Could not submit your test. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }, [attempt.attemptId, lockError, locking, submitting, userId]);

  const statusLabel = resolvePlaybackStatusLabel({
    phase: playback.phase,
    stalled: playback.stalled,
    needsContinueGesture: playback.needsContinueGesture,
  });

  // Always mount the single persistent audio element above conditional views (never unmounts on navigation).
  return (
    <>
      <audio ref={audioRef} preload="auto" className="sr-only" {...playback.audioEventHandlers} />

      {result ? (
        <PaperResult result={result} />
      ) : isLocked ? (
        <PaperConfirmation
          mode="listening_locked"
          unanswered={navigation.unanswered}
          locking={locking}
          lockError={lockError}
          submitting={submitting}
          submitError={submitError}
          onRetryLock={
            pendingLock ? () => void commitLock(pendingLock, true) : undefined
          }
          onSubmit={() => void handleSubmit()}
        />
      ) : (
        <ListeningPaperWorkspace
          model={model}
          learnerLabel={learnerLabel}
          navigation={navigation}
          responses={responses}
          phase={playback.phase}
          statusLabel={statusLabel}
          volume={playback.volume}
          muted={playback.muted}
          starting={playback.starting}
          stalled={playback.stalled}
          needsContinueGesture={playback.needsContinueGesture}
          offline={playback.offline}
          saveStatus={saveStatus}
          playbackError={playback.playbackError}
          staleOwnerNotice={staleOwnerNotice}
          waitNotice={waitNotice}
          focusRequestSeq={focusRequestSeq}
          scrollRequestSeq={scrollRequestSeq}
          onStartPlay={() => void playback.startPlay()}
          onContinueListening={() => void playback.continueListening()}
          onRetryAudio={() => void playback.retryAudio()}
          onVolumeChange={playback.setVolume}
          onToggleMute={playback.toggleMute}
          onSelectQuestion={(itemId) => navigateToItem(itemId, true)}
          onSelectPart={(partId) => {
            const section = navigation.sections.find((s) => s.partId === partId);
            if (section) navigateToItem(section.target.itemId, true);
          }}
          onPrevious={() => {
            if (navigation.previous) navigateToItem(navigation.previous.itemId, true);
          }}
          onNext={() => {
            if (navigation.next) {
              navigateToItem(navigation.next.itemId, true);
            } else {
              setWaitNotice(LISTENING_EARLY_FINISH_MESSAGE);
            }
          }}
          onAttemptFinish={() => {
            setWaitNotice(LISTENING_EARLY_FINISH_MESSAGE);
          }}
          onUpdateAnswer={handleUpdateAnswer}
          onToggleBookmark={handleToggleBookmark}
          onFocusItem={(itemId) => {
            if (currentItemIdRef.current !== itemId) {
              navigateToItem(itemId, false);
            }
          }}
          onReloadLatest={onReloadPage}
          onTakeOverTab={() => {
            claimOwnershipNextRef.current = true;
            setStaleOwnerNotice(false);
            void flushCheckpoint({ ...playback.getSnapshot(), claimOwnership: true });
          }}
          onRenewImageUrl={renewListeningMediaUrlAction}
        />
      )}
    </>
  );
}

export function DigitalListeningRunner({
  userId,
  learnerLabel,
  paperRevision,
  model,
  initialAttempt,
  assignmentId = null,
}: {
  userId: string;
  learnerLabel: string;
  paperRevision: number;
  model: ListeningPaperModel;
  initialAttempt: ActiveTimedAttempt | null;
  assignmentId?: string | null;
}) {
  const [ownerId] = useState<string>(() => generateOwnerId());
  const [attempt, setAttempt] = useState<ActiveTimedAttempt | null>(initialAttempt);
  const [initError, setInitError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [result, setResult] = useState<FinalizedTimedTestResult | null>(null);
  const startedOnceRef = useRef(Boolean(initialAttempt));

  const prepareAttempt = useCallback(async () => {
    setPreparing(true);
    setInitError(null);
    try {
      const res = await prepareDigitalListeningAttemptAction({
        exerciseId: model.exerciseId,
        expectedRevision: paperRevision,
        assignmentId,
        ownerId,
      });
      if (!res.ok) {
        setInitError(res.error);
        return;
      }
      if (res.state.status === "expired_finalized") {
        setResult(res.state.result);
        return;
      }
      if (res.state.status === "active") {
        setAttempt(res.state.attempt);
        return;
      }
      setInitError("Could not prepare this listening test. Please try again.");
    } catch {
      setInitError("Could not prepare this listening test. Please try again.");
    } finally {
      setPreparing(false);
    }
  }, [assignmentId, model.exerciseId, ownerId, paperRevision]);

  useEffect(() => {
    if (startedOnceRef.current) return;
    startedOnceRef.current = true;
    void prepareAttempt();
  }, [prepareAttempt]);

  if (result) {
    return <PaperResult result={result} />;
  }

  if (initError) {
    return (
      <section className="mx-auto my-8 max-w-lg space-y-4 rounded-lg border border-red-300 bg-white p-6">
        <h2 className="text-xl font-bold text-[#1A1A1A]">Unable to open listening test</h2>
        <p role="alert" className="text-sm text-red-800">{initError}</p>
        <button
          type="button"
          disabled={preparing}
          onClick={() => void prepareAttempt()}
          className="min-h-11 rounded bg-[#007E86] px-5 text-sm font-semibold text-white hover:bg-[#006970] disabled:opacity-60"
        >
          {preparing ? "Retrying…" : "Try again"}
        </button>
      </section>
    );
  }

  if (!attempt) {
    return (
      <div className="mx-auto my-16 max-w-md text-center text-sm text-muted-foreground" role="status">
        Preparing your listening test…
      </div>
    );
  }

  return (
    <ListeningSessionView
      userId={userId}
      learnerLabel={learnerLabel}
      paperRevision={paperRevision}
      model={model}
      attempt={attempt}
      ownerId={ownerId}
      onReloadPage={() => window.location.reload()}
    />
  );
}
