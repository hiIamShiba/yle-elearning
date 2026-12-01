import { describe, expect, it } from "vitest";
import {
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
});
