"use client";

import { useEffect, useRef, useState } from "react";
import {
  createMediaRenewer,
  isReviewMediaExpiring,
  withMediaFragment,
  type RenewedMedia,
} from "@/features/learning/review-media";
import { createPlaybackUrl } from "@/lib/media/actions";

export function ReviewMedia({
  assetId,
  src,
  expiresAt,
  fragment,
  label,
  kind,
}: {
  assetId?: string | null;
  src?: string;
  expiresAt?: string;
  fragment?: string;
  label: string;
  kind: "audio" | "image";
}) {
  const [url, setUrl] = useState(src);
  const [failed, setFailed] = useState(false);
  const [retryError, setRetryError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const expiry = useRef(expiresAt);
  const mountedRef = useRef(false);
  const wantPlayRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const renewerRef = useRef<ReturnType<typeof createMediaRenewer> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function getRenewer() {
    renewerRef.current ??= createMediaRenewer();
    return renewerRef.current;
  }

  function applyRenewedMedia(renewed: RenewedMedia, shouldPlay: boolean) {
    expiry.current = renewed.expiresAt;
    setFailed(false);
    setRetryError(false);
    setUrl(renewed.url);

    if (kind === "audio") {
      const currentAudio = audioRef.current;
      if (currentAudio) {
        currentAudio.src = withMediaFragment(renewed.url, fragment);
        currentAudio.load();
        if (shouldPlay) {
          void currentAudio.play().catch(() => {});
        }
      }
    }
  }

  async function renewUrl(explicitRetry = false): Promise<string | null> {
    if (!assetId) return null;
    const targetAssetId = assetId;
    const fetcher = async () => {
      const result = await createPlaybackUrl(targetAssetId);
      if (!mountedRef.current || !result.ok) return null;
      return { url: result.url, expiresAt: result.expiresAt };
    };
    const renewer = getRenewer();
    const renewed = await (explicitRetry ? renewer.retry(fetcher) : renewer.renewOnce(fetcher));
    if (!mountedRef.current || !renewed) return null;
    applyRenewedMedia(renewed, kind === "audio" && wantPlayRef.current);
    return renewed.url;
  }

  function handleLoaded() {
    getRenewer().markLoaded();
    setRetryError(false);
    wantPlayRef.current = false;
  }

  async function handleError() {
    if (!assetId) {
      if (mountedRef.current) setFailed(true);
      return;
    }
    const fresh = await renewUrl(false);
    if (!fresh && mountedRef.current) {
      setRetryError(true);
    }
  }

  async function handleAudioPlay() {
    wantPlayRef.current = true;
    const audio = audioRef.current;
    if (!audio || !assetId || !isReviewMediaExpiring(expiry.current)) {
      return;
    }
    audio.pause();
    const fresh = await renewUrl(false);
    if (!fresh && mountedRef.current) {
      setRetryError(true);
    }
  }

  async function handleRetry() {
    if (!assetId) return;
    setRetrying(true);
    const fresh = await renewUrl(true);
    if (mountedRef.current) {
      setRetrying(false);
      if (!fresh) {
        setRetryError(true);
      }
    }
  }

  const effectiveSrc = url ? withMediaFragment(url, fragment) : undefined;
  if (failed || (!effectiveSrc && !assetId)) {
    return <p className="text-sm text-muted-foreground">{label} is unavailable.</p>;
  }
  if (kind === "image") {
    if (retryError || !effectiveSrc) {
      return (
        <p role="alert" className="text-sm text-muted-foreground">
          Couldn’t load {label}.{" "}
          <button
            type="button"
            onClick={() => {
              void handleRetry();
            }}
            disabled={retrying}
            className="font-medium text-primary underline underline-offset-4 disabled:opacity-50"
          >
            Retry
          </button>
          .
        </p>
      );
    }
    return (
      // Direct access keeps private, short-lived media URLs out of the shared image cache.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={effectiveSrc}
        alt={label}
        loading="lazy"
        className="max-h-60 max-w-full rounded-md border object-contain"
        onLoad={handleLoaded}
        onError={() => {
          void handleError();
        }}
      />
    );
  }
  return (
    <div className="space-y-1.5">
      <audio
        ref={audioRef}
        src={effectiveSrc}
        aria-label={label}
        preload="none"
        controls
        className="max-w-full"
        onLoadedData={handleLoaded}
        onPlay={() => {
          void handleAudioPlay();
        }}
        onError={() => {
          void handleError();
        }}
      />
      {retryError && (
        <p role="alert" className="text-sm text-muted-foreground">
          Couldn’t load this recording.{" "}
          <button
            type="button"
            onClick={() => {
              void handleRetry();
            }}
            disabled={retrying}
            className="font-medium text-primary underline underline-offset-4 disabled:opacity-50"
          >
            Retry
          </button>
          .
        </p>
      )}
    </div>
  );
}
