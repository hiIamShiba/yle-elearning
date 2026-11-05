"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DictationExercisePayload } from "@/features/exercises/dictation/types";
import { createPlaybackUrl } from "@/lib/media/actions";

const RENEW_MARGIN_MS = 30_000;
type Item = DictationExercisePayload["items"][number];

export function DictationPlayer({ item }: { item: Item }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const expiry = useRef(item.expiresAt);
  const busy = useRef(false);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  const [played, setPlayed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function play() {
    const audio = audioRef.current;
    if (!audio || busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      if (!Number.isFinite(Date.parse(expiry.current)) || Date.now() >= Date.parse(expiry.current) - RENEW_MARGIN_MS) {
        const fresh = await createPlaybackUrl(item.mediaAssetId);
        if (!mounted.current || audioRef.current !== audio) return;
        if (!fresh.ok) { setError(fresh.error); return; }
        expiry.current = fresh.expiresAt;
        audio.src = fresh.url;
      }
      audio.currentTime = item.startMs / 1000;
      await audio.play();
      if (mounted.current && audioRef.current === audio) setPlayed(true);
    } catch {
      if (mounted.current && audioRef.current === audio) setError("Could not play the recording. Please try again.");
    } finally {
      busy.current = false;
      if (mounted.current && audioRef.current === audio) setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <audio ref={audioRef} preload="metadata" src={item.audioUrl}
        onError={() => setError("Could not load the recording. Please try again.")}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          if (audio.currentTime * 1000 >= item.endMs) {
            audio.pause();
            audio.currentTime = item.startMs / 1000;
          }
        }}>
        Your browser cannot play this recording.
      </audio>
      <Button type="button" variant="outline" onClick={play} disabled={pending}>
        {pending ? "Loading audio…" : played ? "Replay" : "Play"}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
