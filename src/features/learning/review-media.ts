export const REVIEW_MEDIA_RENEW_MARGIN_MS = 30_000;

export function isReviewMediaExpiring(
  expiresAt: string | undefined,
  nowMs = Date.now(),
  marginMs = REVIEW_MEDIA_RENEW_MARGIN_MS,
): boolean {
  if (!expiresAt) return true;
  const parsed = Date.parse(expiresAt);
  return !Number.isFinite(parsed) || nowMs >= parsed - marginMs;
}

export function withMediaFragment(url: string, fragment?: string): string {
  return fragment ? `${url}${fragment}` : url;
}

export type RenewedMedia = { url: string; expiresAt: string };

export function createMediaRenewer() {
  let retried = false;
  let inFlight: Promise<RenewedMedia | null> | null = null;

  async function runRenewal(
    renew: () => Promise<RenewedMedia | null>,
  ): Promise<RenewedMedia | null> {
    retried = true;
    const promise = (async () => {
      try {
        return await renew();
      } catch {
        return null;
      }
    })();
    inFlight = promise;
    try {
      return await promise;
    } finally {
      if (inFlight === promise) {
        inFlight = null;
      }
    }
  }

  return {
    async renewOnce(renew: () => Promise<RenewedMedia | null>): Promise<RenewedMedia | null> {
      // Join any active renewal first so a simultaneous load error does not fail early.
      if (inFlight) return inFlight;
      if (retried) return null;
      return runRenewal(renew);
    },
    async retry(renew: () => Promise<RenewedMedia | null>): Promise<RenewedMedia | null> {
      if (inFlight) return inFlight;
      return runRenewal(renew);
    },
    markLoaded() {
      retried = false;
    },
  };
}
