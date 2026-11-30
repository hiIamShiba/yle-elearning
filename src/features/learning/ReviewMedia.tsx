"use client";

import { useState } from "react";

export function ReviewMedia({ src, label, kind }: { src?: string; label: string; kind: "audio" | "image" }) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return <p className="text-sm text-muted-foreground">{label} is unavailable.</p>;
  }
  if (kind === "image") {
    // Direct access keeps private, short-lived media URLs out of the shared image cache.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={label} loading="lazy" className="max-h-60 max-w-full rounded-md border object-contain" onError={() => setFailed(true)} />;
  }
  return <audio src={src} aria-label={label} preload="none" controls className="max-w-full" onError={() => setFailed(true)} />;
}
