import { URL_RENEWAL_BUFFER_MS } from "@/features/exercises/test-runner/constants";

export type AudioUrlSnapshot = {
  mediaAssetId: string;
  url: string;
  expiresAt: string;
};

export type PendingAudioResume = {
  mediaAssetId: string;
  positionSec: number;
  shouldPlay: boolean;
};

export function isUrlExpiringSoon(
  expiresAtIso: string,
  nowMs = Date.now(),
  bufferMs = URL_RENEWAL_BUFFER_MS,
): boolean {
  const parsed = Date.parse(expiresAtIso);
  if (Number.isNaN(parsed)) return true;
  return parsed - nowMs <= bufferMs;
}

export function msUntilRenewal(
  expiresAtIso: string,
  nowMs = Date.now(),
  bufferMs = URL_RENEWAL_BUFFER_MS,
): number | null {
  const parsed = Date.parse(expiresAtIso);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, parsed - bufferMs - nowMs);
}

export function captureResumePosition(args: {
  mediaAssetId: string;
  currentTime: number;
  paused: boolean;
  ended: boolean;
}): PendingAudioResume {
  return {
    mediaAssetId: args.mediaAssetId,
    positionSec: Number.isFinite(args.currentTime) && args.currentTime > 0 ? args.currentTime : 0,
    shouldPlay: !args.paused && !args.ended,
  };
}

export function formatPlaybackClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const rounded = Math.floor(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
