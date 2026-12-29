import { describe, expect, it, vi } from "vitest";
import {
  loadLocalListeningRecovery,
  listeningRecoveryKey,
  reconcileListeningRecovery,
} from "@/features/exercises/listening/local-recovery";
import {
  bindGenerationAudioEvents,
  clampTrackOffsetMs,
  isCurrentTrackEvent,
  resolvePlaybackStatusLabel,
  resolveTrackEndedAction,
  shouldPrepareNextTrack,
} from "@/features/exercises/listening/playback-engine";
import { selectListeningRunnerBranch } from "@/features/exercises/listening/runner-routing";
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

    // A stale tab may have made many edits offline since another tab saved.
    const recovered = reconcileListeningRecovery({
      userId: "u1", attemptId: "att-1", paperRevision: 2, mediaSequence: "m1,m2,m3,m4",
      serverCheckpoint: baseCheckpoint, serverAnswers: { "item-14": { text: "newer" } },
      localCopy: { ...offlineLocal, baseAnswerRevision: 2 }, validItemIds: validItems,
    });
    expect(recovered.pendingLock?.responses["item-14"]).toEqual({ text: "newer" });
    expect(recovered.answers["item-14"]).toEqual({ text: "newer" });
  });

  it("rejects malformed local recovery payloads without crashing and falls back to server state", () => {
    const store = new Map<string, string>();
    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    };

    try {
      const key = listeningRecoveryKey("u1", "att-1");
      const malformedPayloads: unknown[] = [
        null,
        123,
        "oops",
        {
          version: 1,
          userId: "u1",
          attemptId: "att-1",
          paperRevision: 2,
          mediaSequence: "m1,m2,m3,m4",
          phase: "playing",
          trackIndex: 1,
          mediaAssetId: "m2",
          offsetMs: 60_000,
          // missing bookmarkedItemIds
          currentItemId: "item-14",
          volume: 0.5,
          pendingAnswerRevision: 9,
          pendingAnswers: {},
          pendingLock: null,
          updatedAt: "2026-12-25T10:10:00.000Z",
        },
        {
          version: 1,
          userId: "u1",
          attemptId: "att-1",
          paperRevision: 2,
          mediaSequence: "m1,m2,m3,m4",
          phase: "playing",
          trackIndex: 1,
          mediaAssetId: "m2",
          offsetMs: 60_000,
          currentItemId: "item-14",
          bookmarkedItemIds: [],
          volume: 0.5,
          pendingAnswerRevision: 9,
          // missing pendingAnswers
          pendingLock: null,
          updatedAt: "2026-12-25T10:10:00.000Z",
        },
        {
          version: 1,
          userId: "u1",
          attemptId: "att-1",
          paperRevision: 2,
          mediaSequence: "m1,m2,m3,m4",
          phase: "invalid_phase",
          trackIndex: 5,
          mediaAssetId: "m2",
          offsetMs: -10,
          currentItemId: null,
          bookmarkedItemIds: [],
          volume: 2,
          pendingAnswerRevision: 1,
          pendingAnswers: {},
          pendingLock: { trackIndex: 2 },
          updatedAt: "2026-12-25T10:10:00.000Z",
        },
      ];

      store.set(key, "{invalid json");
      expect(loadLocalListeningRecovery("u1", "att-1")).toBeNull();

      for (const payload of malformedPayloads) {
        store.set(key, JSON.stringify(payload));
        expect(loadLocalListeningRecovery("u1", "att-1")).toBeNull();

        const reconciled = reconcileListeningRecovery({
          userId: "u1",
          attemptId: "att-1",
          paperRevision: 2,
          mediaSequence: "m1,m2,m3,m4",
          serverCheckpoint: baseCheckpoint,
          serverAnswers: { "item-1": { optionId: "a" } },
          localCopy: payload as ListeningLocalRecovery,
          validItemIds: validItems,
        });
        expect(reconciled.trackIndex).toBe(baseCheckpoint.trackIndex);
        expect(reconciled.offsetMs).toBe(baseCheckpoint.offsetMs);
        expect(reconciled.bookmarkedItemIds).toEqual(baseCheckpoint.bookmarkedItemIds);
        expect(reconciled.answers).toEqual({ "item-1": { optionId: "a" } });
        expect(reconciled.pendingLock).toBeNull();
      }
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });
});

describe("generation-bound audio event guards", () => {
  it("ignores delayed ended/error events from superseded track loads and duplicate ended events", () => {
    const audio = new EventTarget();
    let activeGeneration = 1;
    let activeTrackIndex = 0;
    let handledEndedGen = 0;
    const onAdvance = vi.fn();
    const onFinalCutoff = vi.fn();
    const onError = vi.fn();

    const ctrl0 = new AbortController();
    bindGenerationAudioEvents({
      target: audio,
      signal: ctrl0.signal,
      boundAttemptId: "att-1",
      boundGeneration: 1,
      boundTrackIndex: 0,
      totalTracks: 4,
      getState: () => ({
        activeAttemptId: "att-1",
        activeGeneration,
        activeTrackIndex,
        alreadyLocked: false,
        alreadyHandledEnded: handledEndedGen === 1,
      }),
      markEndedHandled: (gen) => {
        handledEndedGen = gen;
      },
      onLoadedMetadata: vi.fn(),
      onError,
      onAdvance,
      onFinalCutoff,
    });

    // Simulate track 0 advancing to track 1, then track 0 firing duplicate ended & delayed error.
    audio.dispatchEvent(new Event("ended"));
    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(onAdvance).toHaveBeenCalledWith(1);

    audio.dispatchEvent(new Event("ended"));
    expect(onAdvance).toHaveBeenCalledTimes(1);

    // Move active state to track 3 (generation 4) without aborting ctrl0 to prove generation guard works alone too.
    activeGeneration = 4;
    activeTrackIndex = 3;
    audio.dispatchEvent(new Event("ended"));
    audio.dispatchEvent(new Event("error"));
    expect(onFinalCutoff).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();

    // Abort prior load and bind track 3 (generation 4); only one ended triggers final cutoff.
    ctrl0.abort();
    const ctrl3 = new AbortController();
    bindGenerationAudioEvents({
      target: audio,
      signal: ctrl3.signal,
      boundAttemptId: "att-1",
      boundGeneration: 4,
      boundTrackIndex: 3,
      totalTracks: 4,
      getState: () => ({
        activeAttemptId: "att-1",
        activeGeneration,
        activeTrackIndex,
        alreadyLocked: false,
        alreadyHandledEnded: handledEndedGen === 4,
      }),
      markEndedHandled: (gen) => {
        handledEndedGen = gen;
      },
      onLoadedMetadata: vi.fn(),
      onError,
      onAdvance,
      onFinalCutoff,
    });

    audio.dispatchEvent(new Event("ended"));
    audio.dispatchEvent(new Event("ended"));
    expect(onFinalCutoff).toHaveBeenCalledTimes(1);
  });
});

describe("listening rollout and runner routing", () => {
  const validBuilt = {
    ok: true as const,
    model: {
      exerciseId: "ex-1",
      slug: "listening-test-01",
      title: "Listening 1",
      totalQuestions: 25 as const,
      parts: [] as never,
      tracks: [] as never,
      mediaSequence: "m1,m2,m3,m4",
      itemOrder: [],
    },
  };

  it("defaults DIGITAL_LISTENING_SLUGS closed until explicitly enabled", async () => {
    const prev = { ...process.env };
    try {
      process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_service_role_test";
      process.env.R2_ACCOUNT_ID = "acc";
      process.env.R2_ACCESS_KEY_ID = "key";
      process.env.R2_SECRET_ACCESS_KEY = "secret";
      process.env.R2_BUCKET_NAME = "bucket";

      vi.resetModules();
      vi.doMock("server-only", () => ({}));
      const { isDigitalListeningEnabled } = await import("@/features/exercises/listening/rollout");

      delete process.env.DIGITAL_LISTENING_SLUGS;
      expect(isDigitalListeningEnabled("listening-test-01")).toBe(false);

      process.env.DIGITAL_LISTENING_SLUGS = "   ";
      expect(isDigitalListeningEnabled("listening-test-01")).toBe(false);

      process.env.DIGITAL_LISTENING_SLUGS = "none";
      expect(isDigitalListeningEnabled("listening-test-01")).toBe(false);

      process.env.DIGITAL_LISTENING_SLUGS = "false";
      expect(isDigitalListeningEnabled("listening-test-01")).toBe(false);

      process.env.DIGITAL_LISTENING_SLUGS = "listening-test-01, listening-test-02";
      expect(isDigitalListeningEnabled("listening-test-01")).toBe(true);
      expect(isDigitalListeningEnabled("listening-test-03")).toBe(false);

      process.env.DIGITAL_LISTENING_SLUGS = "*";
      expect(isDigitalListeningEnabled("listening-test-04")).toBe(true);
    } finally {
      vi.doUnmock("server-only");
      process.env = prev;
    }
  });

  it("routes expired_finalized and active legacy attempts to TimedTestRunner while resuming active digital attempts", () => {
    expect(
      selectListeningRunnerBranch({
        initialState: {
          status: "expired_finalized",
          result: {
            ok: true,
            attemptId: "att-exp",
            finalizationReason: "expired",
            score: 10,
            maxScore: 25,
            answeredCount: 20,
            unansweredCount: 5,
            items: [],
          },
        },
        enabled: true,
        built: validBuilt,
      }),
    ).toEqual({ kind: "legacy" });

    expect(
      selectListeningRunnerBranch({
        initialState: {
          status: "active",
          attempt: {
            attemptId: "att-legacy",
            startedAt: "2026-12-25T10:00:00.000Z",
            serverNow: "2026-12-25T10:05:00.000Z",
            expiresAt: "2026-12-25T10:30:00.000Z",
            durationMinutes: 30,
            answers: {},
          },
        },
        enabled: true,
        built: validBuilt,
      }),
    ).toEqual({ kind: "legacy" });

    expect(
      selectListeningRunnerBranch({
        initialState: {
          status: "active",
          attempt: {
            attemptId: "att-dig",
            digitalListening: true,
            listeningCheckpoint: baseCheckpoint,
            startedAt: "2026-12-25T10:00:00.000Z",
            serverNow: "2026-12-25T10:05:00.000Z",
            expiresAt: null,
            durationMinutes: null,
            answers: {},
          },
        },
        enabled: false,
        built: validBuilt,
      }),
    ).toMatchObject({ kind: "digital", initialAttempt: { attemptId: "att-dig" } });

    expect(
      selectListeningRunnerBranch({
        initialState: { status: "setup" },
        enabled: false,
        built: validBuilt,
      }),
    ).toEqual({ kind: "legacy" });

    expect(
      selectListeningRunnerBranch({
        initialState: { status: "setup" },
        enabled: true,
        built: { ok: false, reason: "missing_audio", message: "Missing Part 2" },
      }),
    ).toEqual({ kind: "missing_audio", message: "Missing Part 2" });
  });
});
