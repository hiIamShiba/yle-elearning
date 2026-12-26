"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  lockListeningAttemptAction,
  saveListeningAnswersAction,
  saveListeningCheckpointAction,
  takeOverListeningAttemptAction,
} from "@/features/exercises/listening/actions";
import {
  clearLocalListeningRecovery,
  loadLocalListeningRecovery,
  reconcileListeningRecovery,
  saveLocalListeningRecovery,
} from "@/features/exercises/listening/local-recovery";
import { LISTENING_EARLY_FINISH_MESSAGE } from "@/features/exercises/listening/ListeningPaperWorkspace";
import { resolvePlaybackStatusLabel } from "@/features/exercises/listening/playback-engine";
import { isListeningItemAnswered } from "@/features/exercises/listening/presentation";
import {
  createInitialLastVisitedByPart,
  reconcileLockConflict,
  recordNavigationVisit,
  type PendingLockPayload,
} from "@/features/exercises/listening/session-helpers";
import { useListeningPlayback } from "@/features/exercises/listening/useListeningPlayback";
import type {
  ListeningCheckpoint,
  ListeningPaperModel,
  ListeningPhase,
} from "@/features/exercises/listening/types";
import {
  finalizeTimedTestAction,
  renewPartMediaUrlAction,
} from "@/features/exercises/test-runner/actions";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";
import { toResponsePayload } from "@/features/exercises/test-runner/response-payload";
import type {
  ActiveTimedAttempt,
  FinalizedTimedTestResult,
  SavedTestResponse,
} from "@/features/exercises/test-runner/types";

const AUTOSAVE_DEBOUNCE_MS = 350;

export function useListeningSession({
  audioRef,
  userId,
  paperRevision,
  model,
  attempt,
  ownerId,
  onReloadPage,
}: {
  audioRef: React.RefObject<HTMLAudioElement | null>;
  userId: string;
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

  // Use server-only state for SSR and the initial client hydration pass so markup always matches.
  // Local recovery (`localStorage`) is reconciled in the mount effect immediately after hydration.
  const serverInitial = useMemo(
    () =>
      reconcileListeningRecovery({
        userId,
        attemptId: attempt.attemptId,
        paperRevision,
        mediaSequence: model.mediaSequence,
        serverCheckpoint: initialServerCheckpoint,
        serverAnswers: attempt.answers,
        localCopy: null,
        validItemIds,
      }),
    [attempt.answers, attempt.attemptId, initialServerCheckpoint, model.mediaSequence, paperRevision, userId, validItemIds],
  );
  const initialDisplayPhase: ListeningPhase =
    serverInitial.phase === "playing" ? "interrupted" : serverInitial.phase;
  const initialItemId = serverInitial.currentItemId ?? model.itemOrder[0]!;

  const [responses, setResponses] = useState<Record<string, SavedTestResponse>>(serverInitial.answers);
  const [currentItemId, setCurrentItemId] = useState<string>(initialItemId);
  const [lastVisitedByPart, setLastVisitedByPart] = useState<Record<string, string>>(() =>
    createInitialLastVisitedByPart(model.parts, initialItemId),
  );
  const [bookmarkedItemIds, setBookmarkedItemIds] = useState<string[]>(serverInitial.bookmarkedItemIds);
  const [saveStatus, setSaveStatus] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  const [waitNotice, setWaitNotice] = useState<string | null>(null);
  const [staleOwnerNotice, setStaleOwnerNotice] = useState(false);
  const [takingOver, setTakingOver] = useState(false);
  const [takeOverError, setTakeOverError] = useState<string | null>(null);
  const [focusRequestSeq, setFocusRequestSeq] = useState(0);
  const [scrollRequestSeq, setScrollRequestSeq] = useState(0);

  const [isLocked, setIsLocked] = useState(initialDisplayPhase === "locked");
  const [locking, setLocking] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const [pendingLock, setPendingLock] = useState<PendingLockPayload | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<FinalizedTimedTestResult | null>(null);

  const responsesRef = useRef<Record<string, SavedTestResponse>>(serverInitial.answers);
  const touchedItemIdsRef = useRef<Set<string>>(new Set(Object.keys(serverInitial.answers)));
  const currentItemIdRef = useRef<string>(initialItemId);
  const bookmarksRef = useRef<string[]>(serverInitial.bookmarkedItemIds);
  const checkpointRevRef = useRef<number>(initialServerCheckpoint.checkpointRevision);
  const answerRevRef = useRef<number>(serverInitial.pendingAnswerRevision);
  const lastAckedAnswerRevRef = useRef<number>(initialServerCheckpoint.lastAnswerRevision);
  const autosaveTimerRef = useRef<number | null>(null);
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const checkpointInFlightRef = useRef(false);
  const hydratedRecoveryRef = useRef(false);
  const staleOwnerRef = useRef(false);
  const forcePauseRef = useRef<() => void>(() => undefined);
  const pendingLockClaimRef = useRef(false);
  const pendingCheckpointRef = useRef<{
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    mediaAssetId: string;
    offsetMs: number;
    volume: number;
    claimOwnership?: boolean;
  } | null>(null);
  const lockedRef = useRef(initialDisplayPhase === "locked");
  const pendingLockRef = useRef<PendingLockPayload | null>(null);
  const claimOwnershipNextRef = useRef(true);
  const playbackSnapshotRef = useRef<{
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    mediaAssetId: string;
    offsetMs: number;
    volume: number;
  }>({
    phase: initialDisplayPhase === "locked" ? "interrupted" : initialDisplayPhase,
    trackIndex: serverInitial.trackIndex,
    mediaAssetId: serverInitial.mediaAssetId,
    offsetMs: serverInitial.offsetMs,
    volume: serverInitial.volume,
  });

  const persistLocalSnapshot = useCallback(
    (snapshot: {
      phase: ListeningPhase;
      trackIndex: number;
      mediaAssetId: string;
      offsetMs: number;
      volume: number;
      pendingLock?: PendingLockPayload | null;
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
        pendingLock: snapshot.pendingLock !== undefined ? snapshot.pendingLock : pendingLockRef.current,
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
      if (staleOwnerRef.current && !snapshot.claimOwnership) return;
      persistLocalSnapshot(snapshot);
      if (checkpointInFlightRef.current) {
        pendingCheckpointRef.current = snapshot;
        return;
      }

      checkpointInFlightRef.current = true;
      try {
        const claim = snapshot.claimOwnership ?? claimOwnershipNextRef.current;
        const shouldSendAnswers = answerRevRef.current > lastAckedAnswerRevRef.current;
        const sentAnswerRev = shouldSendAnswers ? answerRevRef.current : null;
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
          ...(sentAnswerRev !== null
            ? {
                answerRevision: sentAnswerRev,
                answers: toResponsePayload(responsesRef.current, touchedItemIdsRef.current),
              }
            : {}),
        });

        claimOwnershipNextRef.current = false;

        if (!res.ok) {
          if (res.reason === "stale_owner") {
            staleOwnerRef.current = true;
            setStaleOwnerNotice(true);
            forcePauseRef.current();
          } else if (res.reason === "stale_revision") {
            if (res.checkpoint.activeOwnerId && res.checkpoint.activeOwnerId !== ownerId) {
              staleOwnerRef.current = true;
              setStaleOwnerNotice(true);
              forcePauseRef.current();
            } else {
              checkpointRevRef.current = res.checkpoint.checkpointRevision;
            }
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
        if (sentAnswerRev !== null) {
          lastAckedAnswerRevRef.current = Math.max(lastAckedAnswerRevRef.current, sentAnswerRev);
        }
        staleOwnerRef.current = false;
        setStaleOwnerNotice(false);
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      } finally {
        checkpointInFlightRef.current = false;
        const queued = pendingCheckpointRef.current;
        pendingCheckpointRef.current = null;
        if (queued && !lockedRef.current && (!staleOwnerRef.current || queued.claimOwnership)) {
          void flushCheckpoint(queued);
        }
      }
    },
    [attempt.attemptId, onReloadPage, ownerId, paperRevision, persistLocalSnapshot, userId],
  );

  const commitLock = useCallback(
    async (lockPayload: PendingLockPayload, claimOwnership = false) => {
      pendingLockClaimRef.current = claimOwnership;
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
          expectedCheckpointRevision: checkpointRevRef.current,
          mediaAssetId: lockPayload.mediaAssetId,
          offsetMs: lockPayload.offsetMs,
          answerRevision: lockPayload.answerRevision,
          responses: toResponsePayload(lockPayload.responses, new Set(Object.keys(lockPayload.responses))),
        });

        if (!res.ok) {
          if (res.reason === "superseded") {
            onReloadPage();
            return;
          }
          if (res.reason === "stale_owner" || res.reason === "stale_revision") {
            const reconciled = reconcileLockConflict({
              reason: res.reason,
              ownerId,
              checkpoint: res.checkpoint,
              serverAnswers: res.answers,
              currentPendingLock: lockPayload,
            });
            pendingLockClaimRef.current = reconciled.claimOwnership;
            pendingLockRef.current = reconciled.nextPendingLock;
            setPendingLock(reconciled.nextPendingLock);
            responsesRef.current = reconciled.nextResponses;
            setResponses(reconciled.nextResponses);
            checkpointRevRef.current = reconciled.nextCheckpointRev;
            answerRevRef.current = reconciled.nextAnswerRev;
            lastAckedAnswerRevRef.current = Math.max(
              lastAckedAnswerRevRef.current,
              res.checkpoint.lastAnswerRevision,
            );
            persistLocalSnapshot({
              phase: "locked",
              trackIndex: 3,
              mediaAssetId: reconciled.nextPendingLock.mediaAssetId,
              offsetMs: reconciled.nextPendingLock.offsetMs,
              volume: playbackSnapshotRef.current.volume,
              pendingLock: reconciled.nextPendingLock,
            });
            forcePauseRef.current();
            setLockError(reconciled.errorMessage);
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
        answerRevRef.current = Math.max(answerRevRef.current, res.checkpoint.lastAnswerRevision);
        lastAckedAnswerRevRef.current = Math.max(
          lastAckedAnswerRevRef.current,
          res.checkpoint.lastAnswerRevision,
        );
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
      if (staleOwnerRef.current) return;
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

      const lockPayload: PendingLockPayload = {
        trackIndex: 3,
        mediaAssetId: model.tracks[3].mediaAssetId,
        offsetMs: finalOffsetMs,
        answerRevision: answerRevRef.current,
        responses: snapshotResponses,
        endedAt: new Date().toISOString(),
      };
      void commitLock(lockPayload, false);
    },
    [commitLock, model.itemOrder, model.tracks],
  );

  const playback = useListeningPlayback({
    audioRef,
    attemptId: attempt.attemptId,
    tracks: model.tracks,
    initialPhase: initialDisplayPhase,
    initialTrackIndex: serverInitial.trackIndex,
    initialOffsetMs: serverInitial.offsetMs,
    initialVolume: serverInitial.volume,
    isLocked,
    autoResumeOnMount: false,
    onCheckpointTick: (snapshot) => {
      playbackSnapshotRef.current = snapshot;
      void flushCheckpoint(snapshot);
    },
    onFinalTrackEnded: handleFinalTrackEnded,
  });

  useEffect(() => {
    forcePauseRef.current = playback.forcePauseForTakeover;
  }, [playback.forcePauseForTakeover]);

  useEffect(() => {
    playbackSnapshotRef.current = {
      phase: playback.phase === "locked" ? "interrupted" : playback.phase,
      trackIndex: playback.trackIndex,
      mediaAssetId: playback.mediaAssetId,
      offsetMs: playback.offsetMs,
      volume: playback.volume,
    };
  }, [playback.mediaAssetId, playback.offsetMs, playback.phase, playback.trackIndex, playback.volume]);

  // Reconcile localStorage strictly after hydration so SSR and first client render never diverge.
  // If audio finished offline before reload, lock immediately without resuming playback.
  useEffect(() => {
    if (hydratedRecoveryRef.current) return;
    if (initialServerCheckpoint.phase === "locked") {
      hydratedRecoveryRef.current = true;
      return;
    }

    const timer = window.setTimeout(() => {
      if (hydratedRecoveryRef.current) return;
      hydratedRecoveryRef.current = true;

      const localCopy = loadLocalListeningRecovery(userId, attempt.attemptId);
      const reconciled = reconcileListeningRecovery({
        userId,
        attemptId: attempt.attemptId,
        paperRevision,
        mediaSequence: model.mediaSequence,
        serverCheckpoint: initialServerCheckpoint,
        serverAnswers: attempt.answers,
        localCopy,
        validItemIds,
      });

      responsesRef.current = reconciled.answers;
      touchedItemIdsRef.current = new Set(Object.keys(reconciled.answers));
      const nextCurrent = reconciled.currentItemId ?? model.itemOrder[0]!;
      currentItemIdRef.current = nextCurrent;
      bookmarksRef.current = reconciled.bookmarkedItemIds;
      answerRevRef.current = reconciled.pendingAnswerRevision;
      playbackSnapshotRef.current = {
        phase: reconciled.phase === "locked" ? "interrupted" : reconciled.phase,
        trackIndex: reconciled.trackIndex,
        mediaAssetId: reconciled.mediaAssetId,
        offsetMs: reconciled.offsetMs,
        volume: reconciled.volume,
      };

      setResponses(reconciled.answers);
      setCurrentItemId(nextCurrent);
      setLastVisitedByPart((prev) => ({
        ...prev,
        ...createInitialLastVisitedByPart(model.parts, nextCurrent),
      }));
      setBookmarkedItemIds(reconciled.bookmarkedItemIds);

      if (reconciled.pendingLock) {
        lockedRef.current = true;
        pendingLockRef.current = reconciled.pendingLock;
        setIsLocked(true);
        setPendingLock(reconciled.pendingLock);
        setLocking(true);
        void commitLock(reconciled.pendingLock, true);
        return;
      }

      if (reconciled.hasPendingAnswers) {
        void flushCheckpoint(playbackSnapshotRef.current);
      }

      if (reconciled.phase === "interrupted" || reconciled.phase === "playing") {
        void playback.resumeFromAuthoritativeState({
          phase: "interrupted",
          trackIndex: reconciled.trackIndex,
          offsetMs: reconciled.offsetMs,
          volume: reconciled.volume,
        });
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [
    attempt.answers,
    attempt.attemptId,
    commitLock,
    flushCheckpoint,
    initialServerCheckpoint,
    model.itemOrder,
    model.mediaSequence,
    model.parts,
    paperRevision,
    playback,
    userId,
    validItemIds,
  ]);

  const flushAnswersNow = useCallback(async () => {
    if (lockedRef.current || staleOwnerRef.current) return;
    if (saveInFlightRef.current) return;
    const entries = toResponsePayload(responsesRef.current, touchedItemIdsRef.current);
    if (!entries.length) return;

    const sentRev = answerRevRef.current;
    setSaveStatus("saving");
    const run = (async () => {
      try {
        const res = await saveListeningAnswersAction({
          attemptId: attempt.attemptId,
          ownerId,
          answerRevision: sentRev,
          responses: entries,
        });
        if (!res.ok) {
          if (res.reason === "stale_owner") {
            staleOwnerRef.current = true;
            setStaleOwnerNotice(true);
            forcePauseRef.current();
            setSaveStatus("idle");
            return;
          }
          if (res.reason === "stale_revision") {
            checkpointRevRef.current = res.checkpoint.checkpointRevision;
            answerRevRef.current = res.checkpoint.lastAnswerRevision;
            lastAckedAnswerRevRef.current = res.checkpoint.lastAnswerRevision;
            responsesRef.current = res.answers;
            setResponses(res.answers);
            touchedItemIdsRef.current = new Set(Object.keys(res.answers));
            if (res.checkpoint.activeOwnerId && res.checkpoint.activeOwnerId !== ownerId) {
              staleOwnerRef.current = true;
              setStaleOwnerNotice(true);
              forcePauseRef.current();
            }
            setSaveStatus("idle");
            return;
          }
          if (res.reason === "superseded") {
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
        lastAckedAnswerRevRef.current = Math.max(lastAckedAnswerRevRef.current, sentRev);
        setSaveStatus("saved");
      } catch {
        setSaveStatus("error");
      } finally {
        saveInFlightRef.current = null;
        if (!lockedRef.current && !staleOwnerRef.current && answerRevRef.current > sentRev) {
          void flushAnswersNow();
        }
      }
    })();

    saveInFlightRef.current = run;
    await run;
  }, [attempt.attemptId, onReloadPage, ownerId, userId]);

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
      const fromItemId = currentItemIdRef.current;
      const targetPart = model.parts.find((part) => part.items.some((item) => item.itemId === itemId));
      currentItemIdRef.current = itemId;
      setCurrentItemId(itemId);
      setWaitNotice(null);
      setLastVisitedByPart((prev) => recordNavigationVisit(prev, model.parts, fromItemId, itemId));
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
      if (lockedRef.current || staleOwnerRef.current || staleOwnerNotice) return;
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

  const handleTakeOverTab = useCallback(async () => {
    if (takingOver || lockedRef.current) return;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setTakingOver(true);
    setTakeOverError(null);
    try {
      const res = await takeOverListeningAttemptAction({
        attemptId: attempt.attemptId,
        ownerId,
      });
      if (!res.ok) {
        if (res.reason === "superseded") {
          onReloadPage();
          return;
        }
        setTakeOverError(res.error);
        return;
      }
      if (res.status === "already_finalized") {
        clearLocalListeningRecovery(userId, attempt.attemptId);
        onReloadPage();
        return;
      }

      checkpointRevRef.current = res.checkpoint.checkpointRevision;
      answerRevRef.current = res.checkpoint.lastAnswerRevision;
      lastAckedAnswerRevRef.current = res.checkpoint.lastAnswerRevision;
      responsesRef.current = res.answers;
      touchedItemIdsRef.current = new Set(Object.keys(res.answers));
      setResponses(res.answers);

      const nextBookmarks = res.checkpoint.bookmarkedItemIds.filter((id) => validItemIds.has(id));
      bookmarksRef.current = nextBookmarks;
      setBookmarkedItemIds(nextBookmarks);

      const nextCurrent =
        res.checkpoint.currentItemId && validItemIds.has(res.checkpoint.currentItemId)
          ? res.checkpoint.currentItemId
          : currentItemIdRef.current;
      currentItemIdRef.current = nextCurrent;
      setCurrentItemId(nextCurrent);
      setLastVisitedByPart((prev) => ({
        ...prev,
        ...createInitialLastVisitedByPart(model.parts, nextCurrent),
      }));

      if (res.status === "locked") {
        lockedRef.current = true;
        setIsLocked(true);
        staleOwnerRef.current = false;
        setStaleOwnerNotice(false);
        clearLocalListeningRecovery(userId, attempt.attemptId);
        return;
      }

      const nextPhase = res.checkpoint.phase === "locked" ? "interrupted" : res.checkpoint.phase;
      playbackSnapshotRef.current = {
        phase: nextPhase,
        trackIndex: res.checkpoint.trackIndex,
        mediaAssetId: res.checkpoint.mediaAssetId,
        offsetMs: res.checkpoint.offsetMs,
        volume: res.checkpoint.volume,
      };
      persistLocalSnapshot(playbackSnapshotRef.current);

      staleOwnerRef.current = false;
      setStaleOwnerNotice(false);
      setTakeOverError(null);
      setSaveStatus("saved");

      await playback.resumeFromAuthoritativeState({
        phase: nextPhase,
        trackIndex: res.checkpoint.trackIndex,
        offsetMs: res.checkpoint.offsetMs,
        volume: res.checkpoint.volume,
      });
    } catch {
      setTakeOverError("Could not switch playback to this tab. Please try again.");
    } finally {
      setTakingOver(false);
    }
  }, [attempt.attemptId, model.parts, onReloadPage, ownerId, persistLocalSnapshot, playback, takingOver, userId, validItemIds]);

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

  return {
    audioEventHandlers: playback.audioEventHandlers,
    result,
    isLocked,
    navigation,
    responses,
    confirmation: {
      unanswered: navigation.unanswered,
      locking,
      lockError,
      submitting,
      submitError,
      onRetryLock: pendingLock
        ? () => void commitLock(pendingLock, pendingLockClaimRef.current)
        : undefined,
      onSubmit: () => void handleSubmit(),
    },
    workspacePlayback: {
      phase: playback.phase,
      statusLabel,
      volume: playback.volume,
      muted: playback.muted,
      starting: playback.starting,
      stalled: playback.stalled,
      needsContinueGesture: playback.needsContinueGesture,
      offline: playback.offline,
      playbackError: playback.playbackError,
      onStartPlay: () => void playback.startPlay(),
      onContinueListening: () => void playback.continueListening(),
      onRetryAudio: () => void playback.retryAudio(),
      onVolumeChange: playback.setVolume,
      onToggleMute: playback.toggleMute,
    },
    workspaceSession: {
      saveStatus,
      staleOwnerNotice,
      takingOver,
      takeOverError,
      waitNotice,
      onReloadLatest: onReloadPage,
      onTakeOverTab: () => void handleTakeOverTab(),
    },
    workspaceActions: {
      focusRequestSeq,
      scrollRequestSeq,
      onSelectQuestion: (itemId: string) => navigateToItem(itemId, true),
      onSelectPart: (partId: string) => {
        const section = navigation.sections.find((s) => s.partId === partId);
        if (section) navigateToItem(section.target.itemId, true);
      },
      onPrevious: () => {
        if (navigation.previous) navigateToItem(navigation.previous.itemId, true);
      },
      onNext: () => {
        if (navigation.next) {
          navigateToItem(navigation.next.itemId, true);
        } else {
          setWaitNotice(LISTENING_EARLY_FINISH_MESSAGE);
        }
      },
      onAttemptFinish: () => {
        setWaitNotice(LISTENING_EARLY_FINISH_MESSAGE);
      },
      onUpdateAnswer: handleUpdateAnswer,
      onToggleBookmark: handleToggleBookmark,
      onFocusItem: (itemId: string) => {
        if (currentItemIdRef.current !== itemId) {
          navigateToItem(itemId, false);
        }
      },
      onRenewImageUrl: renewPartMediaUrlAction,
    },
  };
}
