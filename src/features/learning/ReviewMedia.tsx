"use client";

import { useEffect, useRef, useState } from "react";
import { isReviewMediaExpiring, withMediaFragment } from "@/features/learning/review-media";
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
  const expiry = useRef(expiresAt);
  const retriedRef = useRef(false);
  const renewingRef = useRef<Promise<string | null> | null>(null);
  const mountedRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function renewUrl(): Promise<string | null> {
    if (!assetId || retriedRef.current) return null;
    if (renewingRef.current) return renewingRef.current;

    const promise = (async () => {
      retriedRef.current = true;
      const result = await createPlaybackUrl(assetId);
      if (!mountedRef.current || !result.ok) return null;
      expiry.current = result.expiresAt;
      setUrl(result.url);
      return result.url;
    })();

    renewingRef.current = promise;
    try {
      return await promise;
    } finally {
      if (renewingRef.current === promise) {
        renewingRef.current = null;
      }
    }
  }

  function handleLoaded() {
    retriedRef.current = false;
  }

  async function handleError() {
    const fresh = await renewUrl();
    if (!fresh && mountedRef.current) {
      setFailed(true);
    }
  }

  async function handleAudioPlay() {
    const audio = audioRef.current;
    if (!audio || !assetId || !isReviewMediaExpiring(expiry.current) || retriedRef.current) {
      return;
    }
    audio.pause();
    const fresh = await renewUrl();
    if (!mountedRef.current) return;
    if (!fresh) {
      setFailed(true);
      return;
    }
    audio.src = withMediaFragment(fresh, fragment);
    audio.load();
    void audio.play().catch(() => {});
  }

  const effectiveSrc = url ? withMediaFragment(url, fragment) : undefined;
  if (failed || !effectiveSrc) {
    return <p className="text-sm text-muted-foreground">{label} is unavailable.</p>;
  }
  if (kind === "image") {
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
  );
}
