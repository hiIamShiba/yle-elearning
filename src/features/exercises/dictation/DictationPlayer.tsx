"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import type { DictationExercisePayload } from "@/features/exercises/dictation/types";
import { createPlaybackUrl } from "@/lib/media/actions";

const RENEW_MARGIN_MS = 30_000;
type Item = DictationExercisePayload["items"][number];
type ActivePlayer = { cancel: () => void };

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

export function DictationPlayer({ item, activePlayerRef }: {
  item: Item; activePlayerRef: RefObject<ActivePlayer | null>;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const expiry = useRef(item.expiresAt);
  const needsReload = useRef(false);
  const operation = useRef<ActivePlayer | null>(null);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  const [playing, setPlaying] = useState(false);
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

  async function play() {
    const audio = audioRef.current;
    if (!audio) return;
    // Cancel even a player still waiting for renewal or metadata, not just audible audio.
    activePlayerRef.current?.cancel();
    const controller = new AbortController();
    const current: ActivePlayer = { cancel: () => {
      controller.abort();
      audio.pause();
      if (operation.current === current) operation.current = null;
      if (activePlayerRef.current === current) activePlayerRef.current = null;
      if (mounted.current) { setPending(false); setPlaying(false); }
    } };
    operation.current = current;
    activePlayerRef.current = current;
    setPending(true);
    setPlaying(false);
    setError(null);
    try {
      let reload = needsReload.current || !!audio.error;
      if (!Number.isFinite(Date.parse(expiry.current)) || Date.now() >= Date.parse(expiry.current) - RENEW_MARGIN_MS) {
        const fresh = await createPlaybackUrl(item.mediaAssetId);
        if (controller.signal.aborted) return;
        if (!fresh.ok) { setError(fresh.error); current.cancel(); return; }
        expiry.current = fresh.expiresAt;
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
      await audio.play();
      if (controller.signal.aborted) return;
      setPlayed(true);
      setPlaying(true);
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

  return (
    <div className="space-y-2">
      <audio ref={attachAudio} preload="metadata" src={item.audioUrl}
        onError={(event) => handleLoadError(event.currentTarget)}
        onEnded={(event) => {
          operation.current?.cancel();
          event.currentTarget.currentTime = item.startMs / 1000;
        }}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          if (audio.currentTime * 1000 >= item.endMs) {
            operation.current?.cancel();
            audio.pause();
            audio.currentTime = item.startMs / 1000;
          }
        }}>
        Your browser cannot play this recording.
      </audio>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={play} disabled={pending}>
          {pending ? "Loading audio…" : played ? "Replay" : "Play"}
        </Button>
        <Button type="button" variant="outline" onClick={() => operation.current?.cancel()} disabled={!pending && !playing}>
          Stop
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
