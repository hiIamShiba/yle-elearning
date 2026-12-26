import type { ListeningTrack } from "@/features/exercises/listening/types";

export const CHECKPOINT_INTERVAL_MS = 5_000;
export const STALL_SUSPEND_THRESHOLD_MS = 4_000;
export const NEXT_TRACK_PRELOAD_REMAINING_MS = 30_000;

export type TrackPlaybackAction =
  | { kind: "ignore" }
  | { kind: "advance"; nextTrackIndex: 1 | 2 | 3 }
  | { kind: "final_cutoff" };

/**
 * Pure generation-guarded transition resolver for HTMLAudioElement `ended` events.
 * Duplicate or stale callbacks from an earlier track or attempt are ignored.
 */
export function resolveTrackEndedAction(args: {
  activeAttemptId: string;
  eventAttemptId: string;
  activeGeneration: number;
  eventGeneration: number;
  activeTrackIndex: number;
  eventTrackIndex: number;
  totalTracks: number;
  alreadyLocked: boolean;
}): TrackPlaybackAction {
  if (args.alreadyLocked) return { kind: "ignore" };
  if (args.eventAttemptId !== args.activeAttemptId) return { kind: "ignore" };
  if (args.eventGeneration !== args.activeGeneration) return { kind: "ignore" };
  if (args.eventTrackIndex !== args.activeTrackIndex) return { kind: "ignore" };
  if (args.activeTrackIndex < 0 || args.activeTrackIndex >= args.totalTracks) return { kind: "ignore" };

  if (args.activeTrackIndex < args.totalTracks - 1) {
    return { kind: "advance", nextTrackIndex: (args.activeTrackIndex + 1) as 1 | 2 | 3 };
  }
  return { kind: "final_cutoff" };
}

/**
 * Ensures an error/renewal callback belongs to the current active track generation
 * before mutating playback state or retrying URL rotation.
 */
export function isCurrentTrackEvent(args: {
  activeAttemptId: string;
  eventAttemptId: string;
  activeGeneration: number;
  eventGeneration: number;
  activeTrackIndex: number;
  eventTrackIndex: number;
}): boolean {
  return (
    args.eventAttemptId === args.activeAttemptId &&
    args.eventGeneration === args.activeGeneration &&
    args.eventTrackIndex === args.activeTrackIndex
  );
}

/**
 * Returns true when the next track's presigned URL should be refreshed proactively
 * ahead of the track join.
 */
export function shouldPrepareNextTrack(args: {
  trackIndex: number;
  totalTracks: number;
  currentTimeSec: number;
  durationSec: number;
  preloadWindowMs?: number;
}): boolean {
  if (args.trackIndex < 0 || args.trackIndex >= args.totalTracks - 1) return false;
  if (!Number.isFinite(args.durationSec) || args.durationSec <= 0) return true;
  if (!Number.isFinite(args.currentTimeSec) || args.currentTimeSec < 0) return false;
  const remainingMs = (args.durationSec - args.currentTimeSec) * 1000;
  return remainingMs <= (args.preloadWindowMs ?? NEXT_TRACK_PRELOAD_REMAINING_MS);
}

export function clampTrackOffsetMs(offsetMs: number, track: ListeningTrack | undefined): number {
  const safe = Number.isFinite(offsetMs) && offsetMs > 0 ? Math.round(offsetMs) : 0;
  if (track?.durationMs && track.durationMs > 0) {
    return Math.min(safe, track.durationMs);
  }
  return safe;
}

export function resolvePlaybackStatusLabel(args: {
  phase: "waiting_play" | "playing" | "interrupted" | "locked";
  stalled: boolean;
  needsContinueGesture: boolean;
}): string {
  if (args.phase === "locked") return "Recording ended";
  if (args.stalled) return "Reconnecting audio…";
  if (args.needsContinueGesture) return "Ready to continue";
  if (args.phase === "playing") return "Audio is Playing";
  if (args.phase === "interrupted") return "Restoring audio…";
  return "Ready to play";
}

/**
 * Attaches generation- and attempt-bound `ended`, `error`, and `loadedmetadata`
 * listeners to an HTMLAudioElement (or EventTarget) and cancels them via AbortSignal
 * when a new track load supersedes this one. Captures the bound generation/track at
 * bind time rather than reading current mutable refs inside the handler.
 */
export function bindGenerationAudioEvents(args: {
  target: Pick<EventTarget, "addEventListener">;
  signal: AbortSignal;
  boundAttemptId: string;
  boundGeneration: number;
  boundTrackIndex: number;
  totalTracks: number;
  getState: () => {
    activeAttemptId: string;
    activeGeneration: number;
    activeTrackIndex: number;
    alreadyLocked: boolean;
    alreadyHandledEnded: boolean;
  };
  onLoadedMetadata: () => void;
  onError: () => void;
  onAdvance: (nextTrackIndex: 1 | 2 | 3) => void;
  onFinalCutoff: () => void;
  markEndedHandled: (generation: number) => void;
}): void {
  const {
    target,
    signal,
    boundAttemptId,
    boundGeneration,
    boundTrackIndex,
    totalTracks,
    getState,
    onLoadedMetadata,
    onError,
    onAdvance,
    onFinalCutoff,
    markEndedHandled,
  } = args;

  target.addEventListener(
    "loadedmetadata",
    () => {
      const state = getState();
      if (
        !isCurrentTrackEvent({
          activeAttemptId: state.activeAttemptId,
          eventAttemptId: boundAttemptId,
          activeGeneration: state.activeGeneration,
          eventGeneration: boundGeneration,
          activeTrackIndex: state.activeTrackIndex,
          eventTrackIndex: boundTrackIndex,
        })
      ) {
        return;
      }
      onLoadedMetadata();
    },
    { signal },
  );

  target.addEventListener(
    "error",
    () => {
      const state = getState();
      if (state.alreadyLocked) return;
      if (
        !isCurrentTrackEvent({
          activeAttemptId: state.activeAttemptId,
          eventAttemptId: boundAttemptId,
          activeGeneration: state.activeGeneration,
          eventGeneration: boundGeneration,
          activeTrackIndex: state.activeTrackIndex,
          eventTrackIndex: boundTrackIndex,
        })
      ) {
        return;
      }
      onError();
    },
    { signal },
  );

  target.addEventListener(
    "ended",
    () => {
      const state = getState();
      if (state.alreadyHandledEnded) return;
      const action = resolveTrackEndedAction({
        activeAttemptId: state.activeAttemptId,
        eventAttemptId: boundAttemptId,
        activeGeneration: state.activeGeneration,
        eventGeneration: boundGeneration,
        activeTrackIndex: state.activeTrackIndex,
        eventTrackIndex: boundTrackIndex,
        totalTracks,
        alreadyLocked: state.alreadyLocked,
      });
      if (action.kind === "ignore") return;
      markEndedHandled(boundGeneration);
      if (action.kind === "advance") {
        onAdvance(action.nextTrackIndex);
        return;
      }
      onFinalCutoff();
    },
    { signal },
  );
}
