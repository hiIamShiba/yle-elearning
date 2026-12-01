import "server-only";

import type { MediaObjectKey } from "@/lib/media/object-key";
import { findVisibleAssets, readPlaybackAssetsAsService } from "@/lib/media/register";
import { presignDownloadUrl } from "@/lib/media/storage";

const SIGNING_CONCURRENCY = 6;

type Playback = {
  url: string;
  expiresAt: string;
  durationMs: number | null;
};

async function signReadyAssets(assets: Awaited<ReturnType<typeof readPlaybackAssetsAsService>>) {
  const readyAssets = assets.filter((asset) => asset.upload_state === "ready");
  const playback = new Map<string, Playback>();
  for (let start = 0; start < readyAssets.length; start += SIGNING_CONCURRENCY) {
    await Promise.all(
      readyAssets.slice(start, start + SIGNING_CONCURRENCY).map(async (asset) => {
        try {
          const signed = await presignDownloadUrl(asset.object_key as MediaObjectKey);
          playback.set(asset.id, { ...signed, durationMs: asset.duration_ms });
        } catch {
          // Callers handle missing or unavailable assets according to the workspace.
        }
      }),
    );
  }
  return playback;
}

/** Only assets visible through the current session's RLS may reach the object-key query. */
export async function loadVisibleMediaPlayback(assetIds: readonly string[]) {
  if (assetIds.length === 0) return new Map<string, Playback>();
  const visible = await findVisibleAssets(assetIds);
  if (visible.length === 0) return new Map<string, Playback>();
  const assets = await readPlaybackAssetsAsService(visible.map((asset) => asset.id));
  const durationById = new Map(visible.map((asset) => [asset.id, asset.duration_ms]));
  return signReadyAssets(
    assets.map((asset) => ({ ...asset, duration_ms: durationById.get(asset.id) ?? null })),
  );
}

/** Call after staff exercise authorization with IDs collected from that exercise's links and segments. */
export async function loadStaffPreviewMedia(assetIds: readonly string[]) {
  const assets = await readPlaybackAssetsAsService(assetIds).catch(() => []);
  return {
    stateById: new Map(assets.map((asset) => [asset.id, asset.upload_state])),
    playback: await signReadyAssets(assets),
  };
}
