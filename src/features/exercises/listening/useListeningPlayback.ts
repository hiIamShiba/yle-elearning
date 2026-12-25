"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { renewListeningMediaUrlAction } from "@/features/exercises/listening/actions";
import {
  CHECKPOINT_INTERVAL_MS,
  STALL_SUSPEND_THRESHOLD_MS,
  clampTrackOffsetMs,
  isCurrentTrackEvent,
  resolveTrackEndedAction,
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
  audioEventHandlers: {
    onEnded: () => void;
    onError: () => void;
    onPlaying: () => void;
    onWaiting: () => void;
    onStalled: () => void;
    onTimeUpdate: () => void;
    onLoadedMetadata: () => void;
  };
};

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
    onCheckpointTick,
    onFinalTrackEnded,
  } = args;

  const clampedInitTrack = Math.min(3, Math.max(0, initialTrackIndex));
  const clampedInitOffset = Math.max(0, Math.round(initialOffsetMs));
  const clampedInitVolume = Math.min(1, Math.max(0, initialVolume));

  const generationRef = useRef(1);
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
  const [offline, setOffline] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false,
  );
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const onCheckpointTickRef = useRef(onCheckpointTick);
  const onFinalTrackEndedRef = useRef(onFinalTrackEnded);
  useEffect(() => {
    onCheckpointTickRef.current = onCheckpointTick;
    onFinalTrackEndedRef.current = onFinalTrackEnded;
  }, [onCheckpointTick, onFinalTrackEnded]);

  useEffect(() => {
    lockedRef.current = isLocked;
    if (isLocked) {
      finalCutoffFiredRef.current = true;
      phaseRef.current = "locked";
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
      const refreshed = await renewListeningMediaUrlAction(mediaAssetId);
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

  const loadTrackSource = useCallback(async (idx: number, resumeMs: number, autoPlay: boolean, forceRenew = false) => {
    const audio = audioRef.current;
    const track = tracks[idx];
    if (!audio || !track || lockedRef.current) return false;

    const fresh = await ensureFreshUrl(track.mediaAssetId, forceRenew);
    if (!fresh) {
      setPlaybackError("Audio connection is temporarily unavailable. Check your internet connection and retry.");
      setStalled(true);
      phaseRef.current = "interrupted";
      setPhase("interrupted");
      emitCheckpoint("interrupted");
      return false;
    }

    generationRef.current += 1;
    const clampedMs = clampTrackOffsetMs(resumeMs, track);
    trackIndexRef.current = idx;
    offsetMsRef.current = clampedMs;
    setTrackIndex(idx);
    setOffsetMs(clampedMs);
    pendingSeekSecRef.current = clampedMs > 0 ? clampedMs / 1000 : null;
    shouldPlayAfterLoadRef.current = autoPlay;

    audio.volume = volumeRef.current;
    audio.src = fresh.url;
    audio.load();

    if (!autoPlay) return true;

    try {
      await audio.play();
      errorRenewalAttemptRef.current.delete(idx);
      setPlaybackError(null);
      setStalled(false);
      setNeedsContinueGesture(false);
      phaseRef.current = "playing";
      setPhase("playing");
      emitCheckpoint("playing");
      return true;
    } catch (err) {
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
  }, [audioRef, emitCheckpoint, ensureFreshUrl, tracks]);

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
    const audio = audioRef.current;
    if (audio) audio.pause();
    phaseRef.current = "interrupted";
    setPhase("interrupted");
    setStalled(false);
  }, [audioRef, clearStallTimer]);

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
    if (attemptedInitialResumeRef.current || lockedRef.current) return;
    attemptedInitialResumeRef.current = true;
    if (initialPhase === "interrupted" || initialPhase === "playing") {
      void loadTrackSource(trackIndexRef.current, offsetMsRef.current, true, false);
    }
  }, [initialPhase, loadTrackSource]);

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

  // Track online/offline state and flush checkpoint on visibility loss.
  useEffect(() => {
    function handleOnline() {
      setOffline(false);
      if (!lockedRef.current && (stalled || phaseRef.current === "interrupted") && !needsContinueGesture) {
        void retryAudio();
      }
    }
    function handleOffline() {
      setOffline(true);
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden" && !lockedRef.current) {
        emitCheckpoint();
      }
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [emitCheckpoint, needsContinueGesture, retryAudio, stalled]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      clearStallTimer();
      if (audio) audio.pause();
    };
  }, [audioRef, clearStallTimer]);

  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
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
    audio.volume = volumeRef.current;
    if (shouldPlayAfterLoadRef.current && !lockedRef.current && audio.paused) {
      shouldPlayAfterLoadRef.current = false;
      void audio.play().catch((err) => {
        if (err instanceof Error && err.name === "NotAllowedError") {
          setNeedsContinueGesture(true);
          phaseRef.current = "interrupted";
          setPhase("interrupted");
        }
      });
    }
  }, [audioRef]);

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || lockedRef.current) return;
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
    if (lockedRef.current) return;
    setStalled(false);
    setPlaybackError(null);
    setNeedsContinueGesture(false);
    phaseRef.current = "playing";
    setPhase("playing");
  }, [clearStallTimer]);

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

  const handleError = useCallback(() => {
    const eventGen = generationRef.current;
    const eventIdx = trackIndexRef.current;
    if (lockedRef.current || phaseRef.current === "waiting_play") return;
    if (
      !isCurrentTrackEvent({
        activeAttemptId: attemptId,
        eventAttemptId: attemptId,
        activeGeneration: generationRef.current,
        eventGeneration: eventGen,
        activeTrackIndex: trackIndexRef.current,
        eventTrackIndex: eventIdx,
      })
    ) {
      return;
    }

    const attempts = errorRenewalAttemptRef.current.get(eventIdx) ?? 0;
    if (attempts < 2) {
      errorRenewalAttemptRef.current.set(eventIdx, attempts + 1);
      const resumeOffset = offsetMsRef.current;
      void (async () => {
        const track = tracks[eventIdx];
        if (!track) return;
        const fresh = await ensureFreshUrl(track.mediaAssetId, true);
        if (lockedRef.current || generationRef.current !== eventGen || trackIndexRef.current !== eventIdx) {
          return;
        }
        if (fresh) {
          await loadTrackSource(eventIdx, resumeOffset, true, false);
        } else {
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
    setStalled(true);
    setPlaybackError("Audio playback stopped unexpectedly. Press Retry audio to continue from your saved position.");
    phaseRef.current = "interrupted";
    setPhase("interrupted");
    emitCheckpoint("interrupted");
  }, [attemptId, clearStallTimer, emitCheckpoint, ensureFreshUrl, loadTrackSource, tracks]);

  const handleEnded = useCallback(() => {
    const eventGen = generationRef.current;
    const eventIdx = trackIndexRef.current;
    const action = resolveTrackEndedAction({
      activeAttemptId: attemptId,
      eventAttemptId: attemptId,
      activeGeneration: generationRef.current,
      eventGeneration: eventGen,
      activeTrackIndex: trackIndexRef.current,
      eventTrackIndex: eventIdx,
      totalTracks: tracks.length,
      alreadyLocked: lockedRef.current || finalCutoffFiredRef.current,
    });

    if (action.kind === "ignore") return;

    if (action.kind === "advance") {
      clearStallTimer();
      void loadTrackSource(action.nextTrackIndex, 0, true, false);
      return;
    }

    // Valid final track ended -> run L6 cutoff exactly once.
    finalCutoffFiredRef.current = true;
    lockedRef.current = true;
    clearStallTimer();
    const audio = audioRef.current;
    const finalTrack = tracks[3];
    const measuredMs =
      audio && Number.isFinite(audio.duration) && audio.duration > 0
        ? Math.round(audio.duration * 1000)
        : offsetMsRef.current;
    const clampedFinalMs = clampTrackOffsetMs(measuredMs, finalTrack);
    offsetMsRef.current = clampedFinalMs;
    setOffsetMs(clampedFinalMs);
    phaseRef.current = "locked";
    setPhase("locked");
    setStalled(false);
    setNeedsContinueGesture(false);
    onFinalTrackEndedRef.current(clampedFinalMs);
  }, [attemptId, audioRef, clearStallTimer, loadTrackSource, tracks]);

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
    audioEventHandlers: {
      onEnded: handleEnded,
      onError: handleError,
      onPlaying: handlePlaying,
      onWaiting: scheduleStall,
      onStalled: scheduleStall,
      onTimeUpdate: handleTimeUpdate,
      onLoadedMetadata: handleLoadedMetadata,
    },
  };
}
