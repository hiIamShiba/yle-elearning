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
