import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAllLocalListeningRecovery } from "@/features/exercises/listening/local-recovery";
import {
  createInitialLastVisitedByPart,
  reconcileLockConflict,
  recordNavigationVisit,
  type PendingLockPayload,
} from "@/features/exercises/listening/session-helpers";
import type { ListeningCheckpoint } from "@/features/exercises/listening/types";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";

const parts = [
  {
    partId: "p1",
    position: 1,
    items: [
      { itemId: "q1", questionNumber: 1 },
      { itemId: "q2", questionNumber: 2 },
      { itemId: "q3", questionNumber: 3 },
    ],
  },
  {
    partId: "p2",
    position: 2,
    items: [
      { itemId: "q8", questionNumber: 8 },
      { itemId: "q9", questionNumber: 9 },
    ],
  },
];

const basePendingLock: PendingLockPayload = {
  trackIndex: 3,
  mediaAssetId: "audio-4",
  offsetMs: 495_000,
  answerRevision: 4,
  responses: {
    q1: { optionId: "a" },
    q3: { text: "captured" },
  },
  endedAt: "2026-12-26T15:00:00.000Z",
};

const baseCheckpoint: ListeningCheckpoint = {
  attemptId: "att-1",
  paperRevision: 1,
  mediaSequence: "audio-1,audio-2,audio-3,audio-4",
  checkpointRevision: 9,
  phase: "playing",
  trackIndex: 3,
  mediaAssetId: "audio-4",
  offsetMs: 490_000,
  currentItemId: "q3",
  bookmarkedItemIds: [],
  volume: 1,
  activeOwnerId: "tab-other",
  lastAnswerRevision: 6,
  lockedAt: null,
  updatedAt: "2026-12-26T15:00:00.000Z",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("listening session helpers", () => {
  it("preserves the resumed question on first departure to another part", () => {
    const initial = createInitialLastVisitedByPart(parts, "q3");
    expect(initial).toEqual({ p1: "q3" });

    const afterJumpToPart2 = recordNavigationVisit(initial, parts, "q3", "q8");
    const nav = buildPaperNavigation(
      parts,
      "q8",
      afterJumpToPart2,
      [],
      {},
      (response) => Boolean(response?.optionId || response?.text?.trim()),
    );
    expect(nav.sections[0]?.target.questionNumber).toBe(3);
    expect(nav.sections[1]?.target.questionNumber).toBe(8);
  });

  it("keeps newer server edits and unsaved local items when retrying a stale owner lock", () => {
    const reconciled = reconcileLockConflict({
      reason: "stale_owner",
      ownerId: "tab-this",
      checkpoint: baseCheckpoint,
      serverAnswers: { q1: { optionId: "c" }, q8: { optionId: "b" } },
      currentPendingLock: basePendingLock,
    });

    expect(reconciled.claimOwnership).toBe(true);
    expect(reconciled.nextCheckpointRev).toBe(9);
    expect(reconciled.nextAnswerRev).toBe(6);
    expect(reconciled.nextPendingLock.answerRevision).toBe(6);
    expect(reconciled.nextPendingLock.responses).toEqual({
      q1: { optionId: "c" }, q3: { text: "captured" }, q8: { optionId: "b" },
    });
    expect(reconciled.errorMessage.length).toBeGreaterThan(0);
  });

  it("merges server answers and bumps revision on stale_revision without dropping lock", () => {
    const reconciled = reconcileLockConflict({
      reason: "stale_revision",
      ownerId: "tab-this",
      checkpoint: { ...baseCheckpoint, activeOwnerId: "tab-this", checkpointRevision: 12, lastAnswerRevision: 8 },
      serverAnswers: { q1: { optionId: "c" }, q8: { optionId: "b" } },
      currentPendingLock: basePendingLock,
    });

    expect(reconciled.claimOwnership).toBe(false);
    expect(reconciled.nextCheckpointRev).toBe(12);
    expect(reconciled.nextAnswerRev).toBe(8);
    expect(reconciled.nextResponses).toEqual({
      q1: { optionId: "c" },
      q3: { text: "captured" },
      q8: { optionId: "b" },
    });
    expect(reconciled.nextPendingLock.responses).toEqual(reconciled.nextResponses);
    expect(reconciled.errorMessage.length).toBeGreaterThan(0);
  });

  it("clears all yle:listening:v1:* keys on sign-out without touching unrelated keys", () => {
    const store = new Map<string, string>([
      ["yle:listening:v1:user-a:att-1", "{}"],
      ["yle:listening:v1:user-b:att-2", "{}"],
      ["yle:reading:v1:att-9", "{}"],
      ["theme", "dark"],
    ]);
    const mockStorage = {
      get length() {
        return store.size;
      },
      key(index: number) {
        return [...store.keys()][index] ?? null;
      },
      removeItem(key: string) {
        store.delete(key);
      },
      getItem(key: string) {
        return store.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        store.set(key, value);
      },
      clear() {
        store.clear();
      },
    };
    vi.stubGlobal("window", { localStorage: mockStorage });

    clearAllLocalListeningRecovery();

    expect([...store.keys()].sort()).toEqual(["theme", "yle:reading:v1:att-9"]);
  });
});
