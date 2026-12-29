"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import type { DictationExercisePayload } from "@/features/exercises/dictation/types";
import { createPlaybackUrl } from "@/lib/media/actions";

const RENEW_MARGIN_MS = 30_000;
type Item = DictationExercisePayload["items"][number];
export type ActivePlayer = { cancel: () => void };
type Playback = ActivePlayer & { item: Item; seeking: boolean; onEnd?: () => void };

// Seeking before metadata is available can be lost when the new resource loads.
function waitForMetadata(audio: HTMLAudioElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      audio.removeEventListener("loadedmetadata", loaded);
      audio.removeEventListener("error", failed);
      signal.removeEventListener("abort", aborted);
    }
    function loaded() { cleanup(); resolve(); }
    function failed() { cleanup(); reject(new Error("Media could not be loaded")); }
    function aborted() { cleanup(); reject(new Error("Playback cancelled")); }
    if (signal.aborted) { aborted(); return; }
    if (audio.error) { failed(); return; }
    if (audio.readyState >= 1) { loaded(); return; }
    audio.addEventListener("loadedmetadata", loaded);
    audio.addEventListener("error", failed);
    signal.addEventListener("abort", aborted);
  });
}

export function useDictationAudio(initialItem: Item | undefined, activePlayerRef: RefObject<ActivePlayer | null>) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const source = useRef(initialItem && { mediaAssetId: initialItem.mediaAssetId, expiresAt: initialItem.expiresAt });
  const needsReload = useRef(false);
  const operation = useRef<Playback | null>(null);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  const [playingItemId, setPlayingItemId] = useState<string | null>(null);
  const [played, setPlayed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoadError = useCallback((audio: HTMLAudioElement) => {
    if (!audio.error) return;
    needsReload.current = true;
    operation.current?.cancel();
    setError("Could not load the recording. Please try again.");
  }, []);

  const attachAudio = useCallback((audio: HTMLAudioElement | null) => {
    audioRef.current = audio;
    // SSR audio can fail before hydration attaches onError. Reconcile the native
    // state on attachment as well as handling future errors; do not reload here.
    if (audio) handleLoadError(audio);
  }, [handleLoadError]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current?.cancel();
    };
  }, []);

  async function play(item: Item, { rate = 1, onStart, onEnd }: {
    rate?: number; onStart?: () => void; onEnd?: () => void;
  } = {}) {
    const audio = audioRef.current;
    if (!audio) return;
    // Cancel even a player still waiting for renewal or metadata, not just audible audio.
    activePlayerRef.current?.cancel();
    const controller = new AbortController();
    let boundaryTimer: number | undefined;
    const current: Playback = { item, seeking: true, onEnd, cancel: () => {
      window.clearTimeout(boundaryTimer);
      controller.abort();
      audio.pause();
      if (operation.current === current) operation.current = null;
      if (activePlayerRef.current === current) activePlayerRef.current = null;
      if (mounted.current) { setPending(false); setPlayingItemId(null); }
    } };
    operation.current = current;
    activePlayerRef.current = current;
    setPending(true);
    setPlayingItemId(null);
    setError(null);
    try {
      let reload = needsReload.current || !!audio.error;
      if (source.current?.mediaAssetId !== item.mediaAssetId) {
        source.current = { mediaAssetId: item.mediaAssetId, expiresAt: item.expiresAt };
        if (item.audioUrl) audio.src = item.audioUrl;
        reload = true;
      }
      const expiry = Date.parse(source.current.expiresAt);
      if (!Number.isFinite(expiry) || Date.now() >= expiry - RENEW_MARGIN_MS) {
        const fresh = await createPlaybackUrl(item.mediaAssetId);
        if (controller.signal.aborted) return;
        if (!fresh.ok) { setError(fresh.error); current.cancel(); return; }
        source.current = { mediaAssetId: item.mediaAssetId, expiresAt: fresh.expiresAt };
        audio.src = fresh.url;
        reload = true;
      }
      if (reload) {
        audio.load();
        needsReload.current = false;
      }
      await waitForMetadata(audio, controller.signal);
      if (controller.signal.aborted) return;
      audio.currentTime = item.startMs / 1000;
      audio.playbackRate = rate;
      current.seeking = false;
      await audio.play();
      if (controller.signal.aborted) return;
      // Adjacent sentences share a recording. A timeupdate can arrive well into
      // the next sentence, so also schedule a stop against the media clock.
      const checkBoundary = () => {
        if (operation.current !== current) return;
        const remaining = item.endMs - audio.currentTime * 1000;
        if (remaining <= 0) {
          finishSegment(audio);
          return;
        }
        // A buffering pause can leave media time behind the original deadline.
        boundaryTimer = window.setTimeout(checkBoundary, Math.max(5, remaining / audio.playbackRate));
      };
      setPlayed(true);
      setPlayingItemId(item.id);
      onStart?.();
      checkBoundary();
    } catch {
      if (!controller.signal.aborted) {
        needsReload.current = true;
        current.cancel();
        setError("Could not play the recording. Please try again.");
      }
    } finally {
      if (!controller.signal.aborted && mounted.current) setPending(false);
    }
  }

  function finishSegment(audio: HTMLAudioElement) {
    const current = operation.current;
    if (!current || current.seeking) return;
    current.cancel();
    audio.currentTime = current.item.startMs / 1000;
    current.onEnd?.();
  }

  const audio = (
    <audio ref={attachAudio} preload="metadata" src={initialItem?.audioUrl || undefined}
      onError={(event) => handleLoadError(event.currentTarget)}
      onEnded={(event) => {
        if (event.currentTarget.ended) finishSegment(event.currentTarget);
      }}
      onTimeUpdate={(event) => {
        const current = operation.current;
        if (current && event.currentTarget.currentTime * 1000 >= current.item.endMs) {
          finishSegment(event.currentTarget);
        }
      }}>
      Your browser cannot play this recording.
    </audio>
  );

  return { audio, play, stop: () => operation.current?.cancel(), pending, played, playingItemId, error };
}

export function DictationPlayer({ item, activePlayerRef }: {
  item: Item; activePlayerRef: RefObject<ActivePlayer | null>;
}) {
  const player = useDictationAudio(item, activePlayerRef);
  return (
    <div className="space-y-2">
      {player.audio}
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => player.play(item)} disabled={player.pending}>
          {player.pending ? "Loading audio…" : player.played ? "Replay" : "Play"}
        </Button>
        <Button type="button" variant="outline" onClick={player.stop} disabled={!player.pending && !player.playingItemId}>
          Stop
        </Button>
      </div>
      {player.error && <p role="alert" className="text-sm text-destructive">{player.error}</p>}
    </div>
  );
}
