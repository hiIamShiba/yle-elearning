import { describe, expect, it } from "vitest";
import {
  captureResumePosition,
  formatPlaybackClock,
  isUrlExpiringSoon,
  msUntilRenewal,
} from "@/features/exercises/test-runner/audio-state";
import {
  computeAdjustedNowMs,
  computeServerClockOffsetMs,
  formatRemainingTime,
  resolveDefaultDurationMinutes,
  resolveMaxDurationMinutes,
  resolveTimerMilestoneAnnouncement,
  validateTestDurationMinutes,
} from "@/features/exercises/test-runner/constants";

describe("timed test duration and timer helpers", () => {
  it("validates positive whole-minute durations within bounded limits", () => {
    expect(validateTestDurationMinutes(45, 90)).toEqual({ ok: true, durationMinutes: 45 });
    expect(validateTestDurationMinutes(1, 90)).toEqual({ ok: true, durationMinutes: 1 });
    expect(validateTestDurationMinutes(90, 90)).toEqual({ ok: true, durationMinutes: 90 });

    expect(validateTestDurationMinutes(0, 90).ok).toBe(false);
    expect(validateTestDurationMinutes(-5, 90).ok).toBe(false);
    expect(validateTestDurationMinutes(12.5, 90).ok).toBe(false);
    expect(validateTestDurationMinutes(Number.NaN, 90).ok).toBe(false);
    expect(validateTestDurationMinutes(91, 90)).toEqual({
      ok: false,
      error: "Duration must be between 1 and 90 minutes.",
    });
    expect(validateTestDurationMinutes(200, 300)).toEqual({
      ok: false,
      error: "Duration must be between 1 and 180 minutes.",
    });
  });

  it("resolves defaults and caps from exercise settings", () => {
    expect(resolveMaxDurationMinutes({ maxDurationMinutes: 90 })).toBe(90);
    expect(resolveMaxDurationMinutes({ maxDurationMinutes: 500 })).toBe(180);
    expect(resolveDefaultDurationMinutes("reading_test", {})).toBe(45);
    expect(resolveDefaultDurationMinutes("listening_test", {})).toBe(30);
    expect(resolveDefaultDurationMinutes("reading_test", { defaultDurationMinutes: 60 })).toBe(60);
  });

  it("formats remaining clock and emits only discrete accessibility milestones", () => {
    expect(formatRemainingTime(65_000)).toBe("01:05");
    expect(formatRemainingTime(3_661_000)).toBe("1:01:01");
    expect(formatRemainingTime(0)).toBe("00:00");

    expect(resolveTimerMilestoneAnnouncement(301)).toBeNull();
    expect(resolveTimerMilestoneAnnouncement(300)?.milestone).toBe("five_minutes");
    expect(resolveTimerMilestoneAnnouncement(60)?.milestone).toBe("one_minute");
    expect(resolveTimerMilestoneAnnouncement(0)?.milestone).toBe("expired");
  });

  it("compensates for client clock skew using serverNow offset", () => {
    const serverNowIso = "2026-12-12T10:00:00.000Z";
    const expiresAtMs = Date.parse("2026-12-12T10:02:00.000Z");

    // Client clock 5 minutes ahead of server while 2 minutes remain on server.
    const aheadClientMs = Date.parse("2026-12-12T10:05:00.000Z");
    const aheadOffset = computeServerClockOffsetMs(serverNowIso, aheadClientMs);
    expect(aheadOffset).toBe(-300_000);
    const adjustedAhead = computeAdjustedNowMs(aheadClientMs, aheadOffset);
    expect(adjustedAhead).toBe(Date.parse(serverNowIso));
    expect(expiresAtMs - adjustedAhead).toBe(120_000);
    expect(adjustedAhead >= expiresAtMs).toBe(false);

    // Client clock 2 minutes behind server.
    const behindClientMs = Date.parse("2026-12-12T09:58:00.000Z");
    const behindOffset = computeServerClockOffsetMs(serverNowIso, behindClientMs);
    expect(behindOffset).toBe(120_000);
    expect(computeAdjustedNowMs(behindClientMs, behindOffset)).toBe(Date.parse(serverNowIso));

    // Invalid ISO falls back to zero offset.
    expect(computeServerClockOffsetMs("not-a-date", aheadClientMs)).toBe(0);
  });
});

describe("listening audio URL renewal helpers", () => {
  it("computes renewal window ahead of URL expiry", () => {
    const now = Date.parse("2026-11-28T10:00:00.000Z");
    expect(isUrlExpiringSoon("2026-11-28T10:05:00.000Z", now)).toBe(false);
    expect(isUrlExpiringSoon("2026-11-28T10:00:45.000Z", now)).toBe(true);
    expect(msUntilRenewal("2026-11-28T10:05:00.000Z", now)).toBe(240_000);
    expect(msUntilRenewal("2026-11-28T10:00:30.000Z", now)).toBe(0);
  });

  it("preserves playback position and playing intent across URL refresh", () => {
    expect(
      captureResumePosition({
        mediaAssetId: "asset-1",
        currentTime: 142.7,
        paused: false,
        ended: false,
      }),
    ).toEqual({
      mediaAssetId: "asset-1",
      positionSec: 142.7,
      shouldPlay: true,
    });

    expect(
      captureResumePosition({
        mediaAssetId: "asset-1",
        currentTime: 85.2,
        paused: true,
        ended: false,
      }),
    ).toEqual({
      mediaAssetId: "asset-1",
      positionSec: 85.2,
      shouldPlay: false,
    });

    expect(formatPlaybackClock(142.7)).toBe("02:22");
  });
});
