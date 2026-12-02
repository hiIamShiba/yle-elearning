import { describe, expect, it, vi } from "vitest";
import {
  createMediaRenewer,
  isReviewMediaExpiring,
  REVIEW_MEDIA_RENEW_MARGIN_MS,
  withMediaFragment,
} from "@/features/learning/review-media";

describe("review media helpers", () => {
  it("detects when a presigned URL is missing, invalid, expiring soon, or expired", () => {
    const now = Date.parse("2026-12-01T10:00:00.000Z");

    expect(isReviewMediaExpiring(undefined, now)).toBe(true);
    expect(isReviewMediaExpiring("not-a-date", now)).toBe(true);
    expect(isReviewMediaExpiring("2026-12-01T09:59:59.000Z", now)).toBe(true);
    expect(
      isReviewMediaExpiring(new Date(now + REVIEW_MEDIA_RENEW_MARGIN_MS).toISOString(), now),
    ).toBe(true);
    expect(
      isReviewMediaExpiring(new Date(now + REVIEW_MEDIA_RENEW_MARGIN_MS + 1).toISOString(), now),
    ).toBe(false);
    expect(isReviewMediaExpiring("2026-12-01T10:05:00.000Z", now)).toBe(false);
  });

  it("appends media fragments only when provided", () => {
    expect(withMediaFragment("https://cdn.example/audio.mp3", "#t=10,16")).toBe(
      "https://cdn.example/audio.mp3#t=10,16",
    );
    expect(withMediaFragment("https://cdn.example/audio.mp3")).toBe(
      "https://cdn.example/audio.mp3",
    );
  });

  it("coalesces concurrent Play and onError renewals into a single successful result", async () => {
    let resolveRenew!: (value: { url: string; expiresAt: string } | null) => void;
    const renew = vi.fn(
      () =>
        new Promise<{ url: string; expiresAt: string } | null>((resolve) => {
          resolveRenew = resolve;
        }),
    );
    const renewer = createMediaRenewer();

    const playRenewal = renewer.renewOnce(renew);
    const errorRenewal = renewer.renewOnce(renew);
    expect(renew).toHaveBeenCalledTimes(1);

    const fresh = { url: "https://cdn.example/fresh.mp3", expiresAt: "2026-12-01T10:05:00.000Z" };
    resolveRenew(fresh);

    await expect(playRenewal).resolves.toEqual(fresh);
    await expect(errorRenewal).resolves.toEqual(fresh);
  });

  it("bounds automatic retries on rejection and lets an explicit retry succeed in two requests", async () => {
    const fresh = { url: "https://cdn.example/recovered.mp3", expiresAt: "2026-12-01T10:05:00.000Z" };
    const renew = vi
      .fn()
      .mockRejectedValueOnce(new Error("network failure"))
      .mockResolvedValueOnce(fresh);
    const renewer = createMediaRenewer();

    await expect(renewer.renewOnce(renew)).resolves.toBeNull();
    await expect(renewer.renewOnce(renew)).resolves.toBeNull();
    expect(renew).toHaveBeenCalledTimes(1);

    await expect(renewer.retry(renew)).resolves.toEqual(fresh);
    expect(renew).toHaveBeenCalledTimes(2);
  });

  it("prevents repeat automatic renewals until media loads again", async () => {
    const renew = vi
      .fn()
      .mockResolvedValueOnce({ url: "https://cdn.example/1.mp3", expiresAt: "2026-12-01T10:05:00.000Z" })
      .mockResolvedValueOnce({ url: "https://cdn.example/2.mp3", expiresAt: "2026-12-01T10:10:00.000Z" });
    const renewer = createMediaRenewer();

    await expect(renewer.renewOnce(renew)).resolves.toMatchObject({ url: "https://cdn.example/1.mp3" });
    await expect(renewer.renewOnce(renew)).resolves.toBeNull();
    expect(renew).toHaveBeenCalledTimes(1);

    renewer.markLoaded();
    await expect(renewer.renewOnce(renew)).resolves.toMatchObject({ url: "https://cdn.example/2.mp3" });
    expect(renew).toHaveBeenCalledTimes(2);
  });
});
