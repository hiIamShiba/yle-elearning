import { describe, expect, it } from "vitest";
import { reconcileListeningRecovery } from "@/features/exercises/listening/local-recovery";
import {
  clampTrackOffsetMs,
  isCurrentTrackEvent,
  resolvePlaybackStatusLabel,
  resolveTrackEndedAction,
  shouldPrepareNextTrack,
} from "@/features/exercises/listening/playback-engine";
import type { ListeningCheckpoint, ListeningLocalRecovery } from "@/features/exercises/listening/types";

const baseCheckpoint: ListeningCheckpoint = {
  attemptId: "att-1",
  paperRevision: 2,
  mediaSequence: "m1,m2,m3,m4",
  checkpointRevision: 5,
  phase: "playing",
  trackIndex: 1,
  mediaAssetId: "m2",
  offsetMs: 45_000,
  currentItemId: "item-8",
  bookmarkedItemIds: ["item-2"],
  volume: 0.8,
  activeOwnerId: "tab-a",
  lastAnswerRevision: 4,
  lockedAt: null,
  updatedAt: "2026-12-25T10:00:00.000Z",
};

const validItems = new Set(["item-1", "item-2", "item-8", "item-14"]);

describe("Listening playback engine", () => {
  it("advances tracks 0 -> 1 -> 2 -> 3 -> final cutoff and rejects stale/duplicate callbacks", () => {
    expect(
      resolveTrackEndedAction({
        activeAttemptId: "att-1",
        eventAttemptId: "att-1",
        activeGeneration: 3,
        eventGeneration: 3,
        activeTrackIndex: 0,
        eventTrackIndex: 0,
        totalTracks: 4,
        alreadyLocked: false,
      }),
    ).toEqual({ kind: "advance", nextTrackIndex: 1 });

    expect(
      resolveTrackEndedAction({
        activeAttemptId: "att-1",
        eventAttemptId: "att-1",
        activeGeneration: 4,
        eventGeneration: 4,
        activeTrackIndex: 3,
        eventTrackIndex: 3,
        totalTracks: 4,
        alreadyLocked: false,
      }),
    ).toEqual({ kind: "final_cutoff" });

    // Stale generation, wrong attempt, wrong track, or already locked must be ignored.
    expect(
      resolveTrackEndedAction({
        activeAttemptId: "att-1",
        eventAttemptId: "att-1",
        activeGeneration: 5,
        eventGeneration: 4,
        activeTrackIndex: 2,
        eventTrackIndex: 2,
        totalTracks: 4,
        alreadyLocked: false,
      }),
    ).toEqual({ kind: "ignore" });

    expect(
      resolveTrackEndedAction({
        activeAttemptId: "att-1",
        eventAttemptId: "att-2",
        activeGeneration: 5,
        eventGeneration: 5,
        activeTrackIndex: 3,
        eventTrackIndex: 3,
        totalTracks: 4,
        alreadyLocked: false,
      }),
    ).toEqual({ kind: "ignore" });

    expect(
      resolveTrackEndedAction({
        activeAttemptId: "att-1",
        eventAttemptId: "att-1",
        activeGeneration: 5,
        eventGeneration: 5,
        activeTrackIndex: 3,
        eventTrackIndex: 3,
        totalTracks: 4,
        alreadyLocked: true,
      }),
    ).toEqual({ kind: "ignore" });

    expect(
      isCurrentTrackEvent({
        activeAttemptId: "att-1",
        eventAttemptId: "att-1",
        activeGeneration: 2,
        eventGeneration: 1,
        activeTrackIndex: 1,
        eventTrackIndex: 1,
      }),
    ).toBe(false);
  });

  it("preloads next track within window, clamps offsets, and maps status labels", () => {
    expect(
      shouldPrepareNextTrack({
        trackIndex: 0,
        totalTracks: 4,
        currentTimeSec: 80,
        durationSec: 100,
      }),
    ).toBe(true);
    expect(
      shouldPrepareNextTrack({
        trackIndex: 0,
        totalTracks: 4,
        currentTimeSec: 20,
        durationSec: 100,
      }),
    ).toBe(false);
    expect(
      shouldPrepareNextTrack({
        trackIndex: 3,
        totalTracks: 4,
        currentTimeSec: 99,
        durationSec: 100,
      }),
    ).toBe(false);

    expect(
      clampTrackOffsetMs(999_999, {
        trackIndex: 0,
        partId: "p1",
        partKey: "part-1",
        partTitle: "Part 1",
        mediaAssetId: "m1",
        url: "https://x",
        expiresAt: "2026-12-25T12:00:00Z",
        durationMs: 120_000,
      }),
    ).toBe(120_000);

    expect(resolvePlaybackStatusLabel({ phase: "playing", stalled: false, needsContinueGesture: false })).toBe(
      "Audio is Playing",
    );
    expect(resolvePlaybackStatusLabel({ phase: "interrupted", stalled: true, needsContinueGesture: false })).toBe(
      "Reconnecting audio…",
    );
    expect(resolvePlaybackStatusLabel({ phase: "locked", stalled: false, needsContinueGesture: false })).toBe(
      "Recording ended",
    );
  });
});

describe("Listening local recovery reconciliation", () => {
  it("never reopens a locked server attempt even when local copy has newer edits", () => {
    const localCopy: ListeningLocalRecovery = {
      version: 1,
      userId: "u1",
      attemptId: "att-1",
      paperRevision: 2,
      mediaSequence: "m1,m2,m3,m4",
      phase: "playing",
      trackIndex: 2,
      mediaAssetId: "m3",
      offsetMs: 60_000,
      currentItemId: "item-14",
      bookmarkedItemIds: [],
      volume: 0.5,
      pendingAnswerRevision: 99,
      pendingAnswers: { "item-14": { text: "late" } },
      pendingLock: null,
      updatedAt: "2026-12-25T10:05:00.000Z",
    };

    const res = reconcileListeningRecovery({
      userId: "u1",
      attemptId: "att-1",
      paperRevision: 2,
      mediaSequence: "m1,m2,m3,m4",
      serverCheckpoint: { ...baseCheckpoint, phase: "locked", lockedAt: "2026-12-25T10:01:00.000Z" },
      serverAnswers: { "item-14": { text: "locked-value" } },
      localCopy,
      validItemIds: validItems,
    });

    expect(res.phase).toBe("locked");
    expect(res.answers["item-14"]).toEqual({ text: "locked-value" });
    expect(res.hasPendingAnswers).toBe(false);
    expect(res.pendingLock).toBeNull();
  });

  it("never rolls audio backward behind the server and ignores mismatched user or media sequence", () => {
    const olderLocal: ListeningLocalRecovery = {
      version: 1,
      userId: "u1",
      attemptId: "att-1",
      paperRevision: 2,
      mediaSequence: "m1,m2,m3,m4",
      phase: "playing",
      trackIndex: 0,
      mediaAssetId: "m1",
      offsetMs: 12_000,
      currentItemId: "item-1",
      bookmarkedItemIds: [],
      volume: 1,
      pendingAnswerRevision: 2,
      pendingAnswers: { "item-1": { optionId: "old" } },
      pendingLock: null,
      updatedAt: "2026-12-25T09:59:00.000Z",
    };

    const res = reconcileListeningRecovery({
      userId: "u1",
      attemptId: "att-1",
      paperRevision: 2,
      mediaSequence: "m1,m2,m3,m4",
      serverCheckpoint: baseCheckpoint,
      serverAnswers: { "item-1": { optionId: "server-val" } },
      localCopy: olderLocal,
      validItemIds: validItems,
    });
    expect(res.trackIndex).toBe(1);
    expect(res.offsetMs).toBe(45_000);
    expect(res.answers["item-1"]).toEqual({ optionId: "server-val" });

    // Mismatched userId must be discarded.
    const wrongUser = reconcileListeningRecovery({
      userId: "u2",
      attemptId: "att-1",
      paperRevision: 2,
      mediaSequence: "m1,m2,m3,m4",
      serverCheckpoint: baseCheckpoint,
      serverAnswers: {},
      localCopy: { ...olderLocal, trackIndex: 3, offsetMs: 90_000, pendingAnswerRevision: 10 },
      validItemIds: validItems,
    });
    expect(wrongUser.trackIndex).toBe(1);
    expect(wrongUser.hasPendingAnswers).toBe(false);
  });

  it("merges newer offline edits and retains pendingLock until server lock succeeds", () => {
    const offlineLocal: ListeningLocalRecovery = {
      version: 1,
      userId: "u1",
      attemptId: "att-1",
      paperRevision: 2,
      mediaSequence: "m1,m2,m3,m4",
      phase: "locked",
      trackIndex: 3,
      mediaAssetId: "m4",
      offsetMs: 180_000,
      currentItemId: "item-14",
      bookmarkedItemIds: ["item-14"],
      volume: 0.6,
      pendingAnswerRevision: 7,
      pendingAnswers: { "item-14": { text: "rainforest" } },
      pendingLock: {
        trackIndex: 3,
        mediaAssetId: "m4",
        offsetMs: 180_000,
        answerRevision: 7,
        responses: { "item-14": { text: "rainforest" } },
        endedAt: "2026-12-25T10:10:00.000Z",
      },
      updatedAt: "2026-12-25T10:10:00.000Z",
    };

    const res = reconcileListeningRecovery({
      userId: "u1",
      attemptId: "att-1",
      paperRevision: 2,
      mediaSequence: "m1,m2,m3,m4",
      serverCheckpoint: baseCheckpoint,
      serverAnswers: { "item-1": { optionId: "a" } },
      localCopy: offlineLocal,
      validItemIds: validItems,
    });

    expect(res.phase).toBe("locked");
    expect(res.trackIndex).toBe(3);
    expect(res.answers["item-1"]).toEqual({ optionId: "a" });
    expect(res.answers["item-14"]).toEqual({ text: "rainforest" });
    expect(res.pendingLock?.responses["item-1"]).toEqual({ optionId: "a" });
    expect(res.pendingLock?.responses["item-14"]).toEqual({ text: "rainforest" });
    expect(res.needsCheckpointSync).toBe(true);
  });
});
