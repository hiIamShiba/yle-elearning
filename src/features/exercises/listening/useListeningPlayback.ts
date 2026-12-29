"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { renewPartMediaUrlAction } from "@/features/exercises/test-runner/actions";
import {
  CHECKPOINT_INTERVAL_MS,
  STALL_SUSPEND_THRESHOLD_MS,
  bindGenerationAudioEvents,
  clampTrackOffsetMs,
  shouldPrepareNextTrack,
} from "@/features/exercises/listening/playback-engine";
import type { ListeningPhase, ListeningTrack } from "@/features/exercises/listening/types";
import { isUrlExpiringSoon, msUntilRenewal } from "@/features/exercises/test-runner/audio-state";

type TrackUrlEntry = {
  url: string;
  expiresAt: string;
};

export type UseListeningPlaybackArgs = {
  audioRef: React.RefObject<HTMLAudioElement | null>;
  attemptId: string;
  tracks: readonly [ListeningTrack, ListeningTrack, ListeningTrack, ListeningTrack];
  initialPhase: ListeningPhase;
  initialTrackIndex: number;
  initialOffsetMs: number;
  initialVolume: number;
  isLocked: boolean;
  autoResumeOnMount?: boolean;
  onCheckpointTick: (snapshot: {
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    mediaAssetId: string;
    offsetMs: number;
    volume: number;
  }) => void;
  onFinalTrackEnded: (offsetMs: number) => void;
};

export type ListeningPlaybackController = {
  phase: ListeningPhase;
  trackIndex: number;
  mediaAssetId: string;
  offsetMs: number;
  volume: number;
  muted: boolean;
  starting: boolean;
  stalled: boolean;
  needsContinueGesture: boolean;
  offline: boolean;
  playbackError: string | null;
  startPlay: () => Promise<void>;
  continueListening: () => Promise<void>;
  retryAudio: () => Promise<void>;
  setVolume: (next: number) => void;
  toggleMute: () => void;
  getSnapshot: () => {
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    mediaAssetId: string;
    offsetMs: number;
    volume: number;
  };
  forcePauseForTakeover: () => void;
  resumeFromAuthoritativeState: (next: {
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    offsetMs: number;
    volume: number;
  }) => Promise<void>;
  audioEventHandlers: {
    onPlaying: () => void;
    onPause: () => void;
    onWaiting: () => void;
    onStalled: () => void;
    onTimeUpdate: () => void;
  };
};

function subscribeOnlineStatus(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

/**
 * Attempt-level continuous playback controller for digital Listening.
 * Mount once above the question view so question/part navigation never unmounts audio.
 */
export function useListeningPlayback(args: UseListeningPlaybackArgs): ListeningPlaybackController {
  const {
    audioRef,
    attemptId,
    tracks,
    initialPhase,
    initialTrackIndex,
    initialOffsetMs,
    initialVolume,
    isLocked,
    autoResumeOnMount = true,
    onCheckpointTick,
    onFinalTrackEnded,
  } = args;

  const clampedInitTrack = Math.min(3, Math.max(0, initialTrackIndex));
  const clampedInitOffset = Math.max(0, Math.round(initialOffsetMs));
  const clampedInitVolume = Math.min(1, Math.max(0, initialVolume));

  const attemptIdRef = useRef(attemptId);
  const generationRef = useRef(1);
  const loadAbortRef = useRef<AbortController | null>(null);
  const handledEndedGenRef = useRef<number>(0);
  const switchingTrackRef = useRef<boolean>(false);

  const phaseRef = useRef<ListeningPhase>(isLocked ? "locked" : initialPhase);
  const trackIndexRef = useRef<number>(clampedInitTrack);
  const offsetMsRef = useRef<number>(clampedInitOffset);
  const volumeRef = useRef<number>(clampedInitVolume);
  const lastNonZeroVolumeRef = useRef<number>(clampedInitVolume > 0 ? clampedInitVolume : 1);
  const lockedRef = useRef<boolean>(isLocked);
  const finalCutoffFiredRef = useRef<boolean>(isLocked);
  const pendingSeekSecRef = useRef<number | null>(clampedInitOffset > 0 ? clampedInitOffset / 1000 : null);
  const shouldPlayAfterLoadRef = useRef<boolean>(false);
  const renewalInFlightRef = useRef<Set<string>>(new Set());
  const errorRenewalAttemptRef = useRef<Map<number, number>>(new Map());
  const stallTimerRef = useRef<number | null>(null);
  const preloadStartedRef = useRef<Set<number>>(new Set());

  const urlMapRef = useRef<Map<string, TrackUrlEntry>>(
    new Map(tracks.map((track) => [track.mediaAssetId, { url: track.url, expiresAt: track.expiresAt }])),
  );

  const [phase, setPhase] = useState<ListeningPhase>(isLocked ? "locked" : initialPhase);
  const [trackIndex, setTrackIndex] = useState<number>(clampedInitTrack);
  const [offsetMs, setOffsetMs] = useState<number>(clampedInitOffset);
  const [volume, setVolumeState] = useState<number>(clampedInitVolume);
  const [starting, setStarting] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [needsContinueGesture, setNeedsContinueGesture] = useState(false);
  const online = useSyncExternalStore(subscribeOnlineStatus, getOnlineSnapshot, getServerOnlineSnapshot);
  const offline = !online;
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const onCheckpointTickRef = useRef(onCheckpointTick);
  const onFinalTrackEndedRef = useRef(onFinalTrackEnded);
  useEffect(() => {
    attemptIdRef.current = attemptId;
  }, [attemptId]);
  useEffect(() => {
    onCheckpointTickRef.current = onCheckpointTick;
    onFinalTrackEndedRef.current = onFinalTrackEnded;
  }, [onCheckpointTick, onFinalTrackEnded]);

  useEffect(() => {
    lockedRef.current = isLocked;
    if (isLocked) {
      finalCutoffFiredRef.current = true;
      phaseRef.current = "locked";
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      if (stallTimerRef.current !== null) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        audio.pause();
      }
    }
  }, [audioRef, isLocked]);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const emitCheckpoint = useCallback((overridePhase?: Exclude<ListeningPhase, "locked">) => {
    if (lockedRef.current) return;
    const idx = trackIndexRef.current;
    const track = tracks[idx];
    if (!track) return;
    const effectivePhase =
      overridePhase ?? (phaseRef.current === "locked" ? "interrupted" : phaseRef.current);
    onCheckpointTickRef.current({
      phase: effectivePhase,
      trackIndex: idx,
      mediaAssetId: track.mediaAssetId,
      offsetMs: clampTrackOffsetMs(offsetMsRef.current, track),
      volume: volumeRef.current,
    });
  }, [tracks]);

  const ensureFreshUrl = useCallback(async (mediaAssetId: string, force = false): Promise<TrackUrlEntry | null> => {
    const cached = urlMapRef.current.get(mediaAssetId);
    if (!force && cached && !isUrlExpiringSoon(cached.expiresAt)) {
      return cached;
    }
    if (renewalInFlightRef.current.has(mediaAssetId)) {
      return cached ?? null;
    }
    renewalInFlightRef.current.add(mediaAssetId);
    try {
      const refreshed = await renewPartMediaUrlAction(mediaAssetId);
      if (!refreshed.ok) {
        return null;
      }
      const entry = { url: refreshed.url, expiresAt: refreshed.expiresAt };
      urlMapRef.current.set(mediaAssetId, entry);
      return entry;
    } catch {
      return null;
    } finally {
      renewalInFlightRef.current.delete(mediaAssetId);
    }
  }, []);

  const loadTrackSourceRef = useRef<
    (idx: number, resumeMs: number, autoPlay: boolean, forceRenew?: boolean) => Promise<boolean>
  >(async () => false);

  const loadTrackSource = useCallback(async (idx: number, resumeMs: number, autoPlay: boolean, forceRenew = false) => {
    const audio = audioRef.current;
    const track = tracks[idx];
    if (!audio || !track || lockedRef.current) return false;

    // Synchronously bump generation and abort any prior track listeners BEFORE awaiting URL renewal.
    const loadGen = ++generationRef.current;
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    switchingTrackRef.current = true;

    const fresh = await ensureFreshUrl(track.mediaAssetId, forceRenew);
    if (lockedRef.current || generationRef.current !== loadGen) {
      return false;
    }
    if (!fresh) {
      switchingTrackRef.current = false;
      setPlaybackError("Audio connection is temporarily unavailable. Check your internet connection and retry.");
      setStalled(true);
      phaseRef.current = "interrupted";
      setPhase("interrupted");
      emitCheckpoint("interrupted");
      return false;
    }

    const controller = new AbortController();
    loadAbortRef.current = controller;
    const boundAttemptId = attemptIdRef.current;
    const boundGeneration = loadGen;
    const boundTrackIndex = idx;

    const clampedMs = clampTrackOffsetMs(resumeMs, track);
    trackIndexRef.current = idx;
    offsetMsRef.current = clampedMs;
    setTrackIndex(idx);
    setOffsetMs(clampedMs);
    pendingSeekSecRef.current = clampedMs > 0 ? clampedMs / 1000 : null;
    shouldPlayAfterLoadRef.current = autoPlay;

    bindGenerationAudioEvents({
      target: audio,
      signal: controller.signal,
      boundAttemptId,
      boundGeneration,
      boundTrackIndex,
      totalTracks: tracks.length,
      getState: () => ({
        activeAttemptId: attemptIdRef.current,
        activeGeneration: generationRef.current,
        activeTrackIndex: trackIndexRef.current,
        alreadyLocked: lockedRef.current || finalCutoffFiredRef.current,
        alreadyHandledEnded: handledEndedGenRef.current === boundGeneration,
      }),
      markEndedHandled: (gen) => {
        handledEndedGenRef.current = gen;
      },
      onLoadedMetadata: () => {
        if (pendingSeekSecRef.current !== null && pendingSeekSecRef.current > 0) {
          const target =
            Number.isFinite(audio.duration) && audio.duration > 0
              ? Math.min(pendingSeekSecRef.current, Math.max(0, audio.duration - 0.1))
              : pendingSeekSecRef.current;
          try {
            audio.currentTime = target;
          } catch {
            // Ignore seek errors on streaming sources until seekable.
          }
          pendingSeekSecRef.current = null;
        }
        switchingTrackRef.current = false;
        audio.volume = volumeRef.current;
        if (shouldPlayAfterLoadRef.current && !lockedRef.current && audio.paused) {
          shouldPlayAfterLoadRef.current = false;
          void audio.play().catch((err) => {
            if (generationRef.current !== boundGeneration) return;
            if (err instanceof Error && err.name === "NotAllowedError") {
              setNeedsContinueGesture(true);
              phaseRef.current = "interrupted";
              setPhase("interrupted");
            }
          });
        }
      },
      onError: () => {
        if (phaseRef.current === "waiting_play") return;
        const attempts = errorRenewalAttemptRef.current.get(boundTrackIndex) ?? 0;
        if (attempts < 2) {
          errorRenewalAttemptRef.current.set(boundTrackIndex, attempts + 1);
          const resumeOffset = offsetMsRef.current;
          void (async () => {
            const targetTrack = tracks[boundTrackIndex];
            if (!targetTrack) return;
            const renewed = await ensureFreshUrl(targetTrack.mediaAssetId, true);
            if (
              lockedRef.current ||
              generationRef.current !== boundGeneration ||
              trackIndexRef.current !== boundTrackIndex
            ) {
              return;
            }
            if (renewed) {
              await loadTrackSourceRef.current(boundTrackIndex, resumeOffset, true, false);
            } else {
              switchingTrackRef.current = false;
              setStalled(true);
              setPlaybackError("Could not refresh audio access. Please retry.");
              phaseRef.current = "interrupted";
              setPhase("interrupted");
              emitCheckpoint("interrupted");
            }
          })();
          return;
        }

        clearStallTimer();
        switchingTrackRef.current = false;
        setStalled(true);
        setPlaybackError("Audio playback stopped unexpectedly. Press Retry audio to continue from your saved position.");
        phaseRef.current = "interrupted";
        setPhase("interrupted");
        emitCheckpoint("interrupted");
      },
      onAdvance: (nextTrackIndex) => {
        clearStallTimer();
        void loadTrackSourceRef.current(nextTrackIndex, 0, true, false);
      },
      onFinalCutoff: () => {
        finalCutoffFiredRef.current = true;
        lockedRef.current = true;
        switchingTrackRef.current = false;
        clearStallTimer();
        loadAbortRef.current?.abort();
        loadAbortRef.current = null;
        const finalTrack = tracks[3];
        const audioDurationMs =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.round(audio.duration * 1000)
            : 0;
        const measuredMs = Math.max(audioDurationMs, offsetMsRef.current);
        const clampedFinalMs = clampTrackOffsetMs(measuredMs, finalTrack);
        offsetMsRef.current = clampedFinalMs;
        setOffsetMs(clampedFinalMs);
        phaseRef.current = "locked";
        setPhase("locked");
        setStalled(false);
        setNeedsContinueGesture(false);
        onFinalTrackEndedRef.current(clampedFinalMs);
      },
    });

    audio.volume = volumeRef.current;
    audio.src = fresh.url;
    audio.load();

    if (!autoPlay) {
      switchingTrackRef.current = false;
      return true;
    }

    try {
      await audio.play();
      if (generationRef.current !== boundGeneration || lockedRef.current) {
        return false;
      }
      errorRenewalAttemptRef.current.delete(idx);
      setPlaybackError(null);
      setStalled(false);
      setNeedsContinueGesture(false);
      phaseRef.current = "playing";
      setPhase("playing");
      emitCheckpoint("playing");
      return true;
    } catch (err) {
      if (generationRef.current !== boundGeneration || lockedRef.current) {
        return false;
      }
      switchingTrackRef.current = false;
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError") {
        setNeedsContinueGesture(true);
        setPlaybackError(null);
        phaseRef.current = "interrupted";
        setPhase("interrupted");
        return false;
      }
      setPlaybackError("Could not start playback. Press the button to try again.");
      phaseRef.current = phaseRef.current === "waiting_play" ? "waiting_play" : "interrupted";
      setPhase(phaseRef.current);
      return false;
    }
  }, [audioRef, clearStallTimer, emitCheckpoint, ensureFreshUrl, tracks]);

  useEffect(() => {
    loadTrackSourceRef.current = loadTrackSource;
  }, [loadTrackSource]);

  const startPlay = useCallback(async () => {
    if (lockedRef.current || starting || phaseRef.current === "playing") return;
    setStarting(true);
    setPlaybackError(null);
    try {
      const idx = trackIndexRef.current;
      const resumeMs = offsetMsRef.current;
      const ok = await loadTrackSource(idx, resumeMs, true, false);
      if (!ok && phaseRef.current === "waiting_play") {
        setPlaybackError("Could not start the recording. Please press Play again.");
      }
    } finally {
      setStarting(false);
    }
  }, [loadTrackSource, starting]);

  const continueListening = useCallback(async () => {
    if (lockedRef.current || starting) return;
    setStarting(true);
    setPlaybackError(null);
    setNeedsContinueGesture(false);
    try {
      await loadTrackSource(trackIndexRef.current, offsetMsRef.current, true, false);
    } finally {
      setStarting(false);
    }
  }, [loadTrackSource, starting]);

  const retryAudio = useCallback(async () => {
    if (lockedRef.current || starting) return;
    setStarting(true);
    setPlaybackError(null);
    clearStallTimer();
    try {
      await loadTrackSource(trackIndexRef.current, offsetMsRef.current, true, true);
    } finally {
      setStarting(false);
    }
  }, [clearStallTimer, loadTrackSource, starting]);

  const setVolume = useCallback((next: number) => {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(next) ? next : 1));
    if (clamped > 0) lastNonZeroVolumeRef.current = clamped;
    volumeRef.current = clamped;
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, [audioRef]);

  const toggleMute = useCallback(() => {
    if (volumeRef.current > 0) {
      lastNonZeroVolumeRef.current = volumeRef.current;
      setVolume(0);
    } else {
      setVolume(lastNonZeroVolumeRef.current || 1);
    }
  }, [setVolume]);

  const forcePauseForTakeover = useCallback(() => {
    clearStallTimer();
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    generationRef.current += 1;
    switchingTrackRef.current = false;
    const audio = audioRef.current;
    if (audio) audio.pause();
    phaseRef.current = "interrupted";
    setPhase("interrupted");
    setStalled(false);
  }, [audioRef, clearStallTimer]);

  const resumeFromAuthoritativeState = useCallback(
    async (next: {
      phase: Exclude<ListeningPhase, "locked">;
      trackIndex: number;
      offsetMs: number;
      volume: number;
    }) => {
      if (lockedRef.current) return;
      clearStallTimer();
      setPlaybackError(null);
      setStalled(false);
      setNeedsContinueGesture(false);

      const clampedTrack = Math.min(3, Math.max(0, next.trackIndex));
      const targetTrack = tracks[clampedTrack];
      const clampedOffset = clampTrackOffsetMs(next.offsetMs, targetTrack);
      const clampedVolume = Math.min(1, Math.max(0, Number.isFinite(next.volume) ? next.volume : 1));

      if (clampedVolume > 0) lastNonZeroVolumeRef.current = clampedVolume;
      trackIndexRef.current = clampedTrack;
      offsetMsRef.current = clampedOffset;
      volumeRef.current = clampedVolume;
      setTrackIndex(clampedTrack);
      setOffsetMs(clampedOffset);
      setVolumeState(clampedVolume);
      if (audioRef.current) {
        audioRef.current.volume = clampedVolume;
      }

      if (next.phase === "waiting_play") {
        phaseRef.current = "waiting_play";
        setPhase("waiting_play");
        return;
      }

      await loadTrackSource(clampedTrack, clampedOffset, true, false);
    },
    [audioRef, clearStallTimer, loadTrackSource, tracks],
  );

  const getSnapshot = useCallback(() => {
    const idx = trackIndexRef.current;
    const track = tracks[idx]!;
    return {
      phase: (phaseRef.current === "locked" ? "interrupted" : phaseRef.current) as Exclude<ListeningPhase, "locked">,
      trackIndex: idx,
      mediaAssetId: track.mediaAssetId,
      offsetMs: clampTrackOffsetMs(offsetMsRef.current, track),
      volume: volumeRef.current,
    };
  }, [tracks]);

  // Recover interrupted attempts automatically where browser autoplay policy permits.
  const attemptedInitialResumeRef = useRef(false);
  useEffect(() => {
    if (!autoResumeOnMount || attemptedInitialResumeRef.current || lockedRef.current) return;
    attemptedInitialResumeRef.current = true;
    if (initialPhase === "interrupted" || initialPhase === "playing") {
      void loadTrackSource(trackIndexRef.current, offsetMsRef.current, true, false);
    }
  }, [autoResumeOnMount, initialPhase, loadTrackSource]);

  // Keep current track URL refreshed proactively without interrupting playback unless reload is required.
  useEffect(() => {
    if (isLocked) return;
    const currentTrack = tracks[trackIndex];
    if (!currentTrack) return;
    const cached = urlMapRef.current.get(currentTrack.mediaAssetId);
    const delayMs = cached ? msUntilRenewal(cached.expiresAt) : 0;
    if (delayMs === null) return;
    const timer = window.setTimeout(() => {
      void ensureFreshUrl(currentTrack.mediaAssetId, true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [ensureFreshUrl, isLocked, trackIndex, tracks]);

  // 5-second periodic checkpoint while actively playing.
  useEffect(() => {
    if (isLocked || phase !== "playing") return;
    const timer = window.setInterval(() => {
      if (lockedRef.current || phaseRef.current !== "playing") return;
      emitCheckpoint("playing");
    }, CHECKPOINT_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [emitCheckpoint, isLocked, phase]);

  // Retry audio on reconnect and flush checkpoint on visibility loss.
  useEffect(() => {
    function handleOnline() {
      if (!lockedRef.current && (stalled || phaseRef.current === "interrupted") && !needsContinueGesture) {
        void retryAudio();
      }
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden" && !lockedRef.current) {
        emitCheckpoint();
      }
    }
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [emitCheckpoint, needsContinueGesture, retryAudio, stalled]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      clearStallTimer();
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      if (audio) audio.pause();
    };
  }, [audioRef, clearStallTimer]);

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || lockedRef.current || switchingTrackRef.current || pendingSeekSecRef.current !== null) {
      return;
    }
    const currentMs = Math.max(0, Math.round(audio.currentTime * 1000));
    if (currentMs > offsetMsRef.current || trackIndexRef.current !== trackIndex) {
      offsetMsRef.current = currentMs;
      setOffsetMs(currentMs);
    }

    const idx = trackIndexRef.current;
    if (
      !preloadStartedRef.current.has(idx + 1) &&
      shouldPrepareNextTrack({
        trackIndex: idx,
        totalTracks: tracks.length,
        currentTimeSec: audio.currentTime,
        durationSec: audio.duration,
      })
    ) {
      const nextTrack = tracks[idx + 1];
      if (nextTrack) {
        preloadStartedRef.current.add(idx + 1);
        void ensureFreshUrl(nextTrack.mediaAssetId, false);
      }
    }
  }, [audioRef, ensureFreshUrl, trackIndex, tracks]);

  const handlePlaying = useCallback(() => {
    clearStallTimer();
    switchingTrackRef.current = false;
    if (lockedRef.current) return;
    setStalled(false);
    setPlaybackError(null);
    setNeedsContinueGesture(false);
    phaseRef.current = "playing";
    setPhase("playing");
  }, [clearStallTimer]);

  const handlePause = useCallback(() => {
    const audio = audioRef.current;
    // End-of-track, takeover, source replacement and teardown also dispatch pause.
    if (!audio?.paused || audio.ended || lockedRef.current || switchingTrackRef.current ||
        phaseRef.current !== "playing" || !loadAbortRef.current) return;
    clearStallTimer();
    handleTimeUpdate();
    phaseRef.current = "interrupted";
    setPhase("interrupted");
    setNeedsContinueGesture(true);
    emitCheckpoint("interrupted");
  }, [audioRef, clearStallTimer, emitCheckpoint, handleTimeUpdate]);

  const scheduleStall = useCallback(() => {
    if (lockedRef.current || phaseRef.current === "waiting_play" || stallTimerRef.current !== null) return;
    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = null;
      if (lockedRef.current) return;
      setStalled(true);
      setPlaybackError("Playback stalled. Check your connection and retry to continue from where you stopped.");
      phaseRef.current = "interrupted";
      setPhase("interrupted");
      emitCheckpoint("interrupted");
    }, STALL_SUSPEND_THRESHOLD_MS);
  }, [emitCheckpoint]);

  const currentTrack = tracks[trackIndex] ?? tracks[0];

  return {
    phase: isLocked ? "locked" : phase,
    trackIndex,
    mediaAssetId: currentTrack.mediaAssetId,
    offsetMs,
    volume,
    muted: volume === 0,
    starting,
    stalled: isLocked ? false : stalled,
    needsContinueGesture: isLocked ? false : needsContinueGesture,
    offline,
    playbackError,
    startPlay,
    continueListening,
    retryAudio,
    setVolume,
    toggleMute,
    getSnapshot,
    forcePauseForTakeover,
    resumeFromAuthoritativeState,
    audioEventHandlers: {
      onPlaying: handlePlaying,
      onPause: handlePause,
      onWaiting: scheduleStall,
      onStalled: scheduleStall,
      onTimeUpdate: handleTimeUpdate,
    },
  };
}
