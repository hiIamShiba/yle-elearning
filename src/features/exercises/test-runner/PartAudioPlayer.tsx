"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ResolvedMediaAsset } from "@/features/exercises/contracts/types";
import {
  captureResumePosition,
  formatPlaybackClock,
  msUntilRenewal,
  type AudioUrlSnapshot,
  type PendingAudioResume,
} from "@/features/exercises/test-runner/audio-state";

type RenewUrlFn = (
  mediaAssetId: string,
) => Promise<{ ok: true; url: string; expiresAt: string } | { ok: false; error: string }>;

type PartAudioPlayerProps = {
  partTitle: string;
  asset: ResolvedMediaAsset;
  disabled?: boolean;
  onRenewUrl: RenewUrlFn;
};

/**
 * Mount with `key={partId}` so changing parts automatically unmounts and stops
 * the previous part's track while starting the next part cleanly from 00:00.
 */
export function PartAudioPlayer({
  partTitle,
  asset,
  disabled = false,
  onRenewUrl,
}: PartAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const resumeRef = useRef<PendingAudioResume | null>(null);
  const renewingRef = useRef(false);

  const [snapshot, setSnapshot] = useState<AudioUrlSnapshot>({
    mediaAssetId: asset.mediaAssetId,
    url: asset.url,
    expiresAt: asset.expiresAt,
  });
  const [status, setStatus] = useState<"idle" | "playing" | "paused">("idle");
  const [currentTime, setCurrentTime] = useState(0);
  const [durationSec, setDurationSec] = useState(
    asset.durationMs && asset.durationMs > 0 ? asset.durationMs / 1000 : 0,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (audio) {
        audio.pause();
      }
    };
  }, []);

  const renewPlaybackUrl = useCallback(async () => {
    if (renewingRef.current || disabled) return;
    renewingRef.current = true;
    const audio = audioRef.current;
    if (audio) {
      resumeRef.current = captureResumePosition({
        mediaAssetId: snapshot.mediaAssetId,
        currentTime: audio.currentTime,
        paused: audio.paused,
        ended: audio.ended,
      });
    }
    try {
      const refreshed = await onRenewUrl(snapshot.mediaAssetId);
      if (refreshed.ok) {
        setErrorMsg(null);
        setSnapshot({
          mediaAssetId: snapshot.mediaAssetId,
          url: refreshed.url,
          expiresAt: refreshed.expiresAt,
        });
      } else {
        setErrorMsg(refreshed.error);
      }
    } finally {
      renewingRef.current = false;
    }
  }, [disabled, onRenewUrl, snapshot.mediaAssetId]);

  useEffect(() => {
    if (disabled) return;
    const delayMs = msUntilRenewal(snapshot.expiresAt);
    if (delayMs === null) return;
    const timer = window.setTimeout(() => {
      void renewPlaybackUrl();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [disabled, snapshot.expiresAt, renewPlaybackUrl]);

  async function handlePlay() {
    if (disabled) return;
    const audio = audioRef.current;
    if (!audio) return;
    setErrorMsg(null);
    try {
      await audio.play();
      setStatus("playing");
    } catch {
      setErrorMsg("Could not start playback. Please press Play again.");
    }
  }

  function handlePause() {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    setStatus("paused");
  }

  function handleStop() {
    const audio = audioRef.current;
    resumeRef.current = null;
    if (audio) {
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek errors before metadata finishes loading.
      }
    }
    setCurrentTime(0);
    setStatus("idle");
  }

  function handleLoadedMetadata() {
    const audio = audioRef.current;
    if (!audio) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setDurationSec(audio.duration);
    }
    const pending = resumeRef.current;
    if (pending && pending.mediaAssetId === snapshot.mediaAssetId) {
      resumeRef.current = null;
      if (pending.positionSec > 0) {
        try {
          audio.currentTime = pending.positionSec;
          setCurrentTime(pending.positionSec);
        } catch {
          // Ignore seek errors on partial streams.
        }
      }
      if (pending.shouldPlay && !disabled) {
        void audio
          .play()
          .then(() => setStatus("playing"))
          .catch(() => setStatus("paused"));
      }
    }
  }

  return (
    <section
      aria-label={`Audio player for ${partTitle}`}
      className="rounded-xl border bg-card p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Part audio recording</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatPlaybackClock(currentTime)}
            {durationSec > 0 ? ` / ${formatPlaybackClock(durationSec)}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={disabled || status === "playing"}
            onClick={() => void handlePlay()}
          >
            Play
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || status !== "playing"}
            onClick={handlePause}
          >
            Pause
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || status === "idle"}
            onClick={handleStop}
          >
            Stop
          </Button>
        </div>
      </div>

      <audio
        ref={audioRef}
        src={snapshot.url}
        preload="auto"
        className="w-full"
        controls={false}
        onLoadedMetadata={handleLoadedMetadata}
        onPlaying={() => setStatus("playing")}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onEnded={() => {
          setStatus("idle");
          setCurrentTime(0);
        }}
        onError={() => {
          void renewPlaybackUrl();
        }}
      />

      {errorMsg && (
        <p role="alert" className="text-xs text-destructive">
          {errorMsg}
        </p>
      )}
    </section>
  );
}
