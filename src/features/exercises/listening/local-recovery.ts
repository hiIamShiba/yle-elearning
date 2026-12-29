import { z } from "zod";
import type { ListeningCheckpoint, ListeningLocalRecovery } from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

const STORAGE_PREFIX = "yle:listening:v1";

const savedTestResponseSchema = z.object({
  optionId: z.string().optional(),
  text: z.string().optional(),
});

const pendingLockSchema = z.object({
  trackIndex: z.literal(3),
  mediaAssetId: z.string().min(1),
  offsetMs: z.number().finite().min(0),
  answerRevision: z.number().int().min(0),
  responses: z.record(z.string(), savedTestResponseSchema),
  endedAt: z.string(),
});

export const listeningLocalRecoverySchema = z.object({
  version: z.literal(1),
  userId: z.string().min(1),
  attemptId: z.string().min(1),
  paperRevision: z.number().int().positive(),
  mediaSequence: z.string().min(1),
  phase: z.enum(["waiting_play", "playing", "interrupted", "locked"]),
  trackIndex: z.number().int().min(0).max(3),
  mediaAssetId: z.string().min(1),
  offsetMs: z.number().finite().min(0),
  currentItemId: z.string().nullable(),
  bookmarkedItemIds: z.array(z.string()),
  volume: z.number().finite().min(0).max(1),
  baseAnswerRevision: z.number().int().min(0).optional(),
  pendingAnswerRevision: z.number().int().min(0),
  pendingAnswers: z.record(z.string(), savedTestResponseSchema),
  pendingLock: pendingLockSchema.nullable(),
  updatedAt: z.string(),
});

export function listeningRecoveryKey(userId: string, attemptId: string): string {
  return `${STORAGE_PREFIX}:${userId}:${attemptId}`;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadLocalListeningRecovery(
  userId: string,
  attemptId: string,
): ListeningLocalRecovery | null {
  const storage = getSafeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(listeningRecoveryKey(userId, attemptId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const validated = listeningLocalRecoverySchema.safeParse(parsed);
    if (!validated.success) return null;
    if (validated.data.userId !== userId || validated.data.attemptId !== attemptId) {
      return null;
    }
    return validated.data;
  } catch {
    return null;
  }
}

export function saveLocalListeningRecovery(copy: ListeningLocalRecovery): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(listeningRecoveryKey(copy.userId, copy.attemptId), JSON.stringify(copy));
  } catch {
    // Storage quota or privacy mode must never break playback.
  }
}

export function clearLocalListeningRecovery(userId: string, attemptId: string): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.removeItem(listeningRecoveryKey(userId, attemptId));
  } catch {
    // Ignore storage cleanup errors.
  }
}

export function clearAllLocalListeningRecovery(): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    const prefix = `${STORAGE_PREFIX}:`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(prefix)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage cleanup errors.
  }
}

export type ReconciledListeningState = {
  phase: ListeningCheckpoint["phase"];
  trackIndex: number;
  mediaAssetId: string;
  offsetMs: number;
  currentItemId: string | null;
  bookmarkedItemIds: string[];
  volume: number;
  answers: Record<string, SavedTestResponse>;
  hasPendingAnswers: boolean;
  pendingAnswerRevision: number;
  pendingAnswers: Record<string, SavedTestResponse>;
  pendingLock: ListeningLocalRecovery["pendingLock"];
  needsCheckpointSync: boolean;
};

/**
 * Reconciles an attempt-scoped local recovery copy against the authoritative server state.
 * - Validates the complete local recovery record and falls back to server state if malformed.
 * - Never reopens a server-locked attempt.
 * - Never rolls audio track or offset backward behind the server.
 * - Discards local copies belonging to another user, attempt, paper revision, or media sequence.
 */
export function reconcileListeningRecovery(args: {
  userId: string;
  attemptId: string;
  paperRevision: number;
  mediaSequence: string;
  serverCheckpoint: ListeningCheckpoint;
  serverAnswers: Record<string, SavedTestResponse>;
  localCopy: ListeningLocalRecovery | null;
  validItemIds: ReadonlySet<string>;
}): ReconciledListeningState {
  const { serverCheckpoint, serverAnswers, validItemIds } = args;

  const baseBookmarks = serverCheckpoint.bookmarkedItemIds.filter((id) => validItemIds.has(id));
  const baseCurrent =
    serverCheckpoint.currentItemId && validItemIds.has(serverCheckpoint.currentItemId)
      ? serverCheckpoint.currentItemId
      : null;

  // Authoritative lock always wins — never reopen or apply local edits over a locked attempt.
  if (serverCheckpoint.phase === "locked") {
    return {
      phase: "locked",
      trackIndex: serverCheckpoint.trackIndex,
      mediaAssetId: serverCheckpoint.mediaAssetId,
      offsetMs: serverCheckpoint.offsetMs,
      currentItemId: baseCurrent,
      bookmarkedItemIds: baseBookmarks,
      volume: serverCheckpoint.volume,
      answers: { ...serverAnswers },
      hasPendingAnswers: false,
      pendingAnswerRevision: serverCheckpoint.lastAnswerRevision,
      pendingAnswers: {},
      pendingLock: null,
      needsCheckpointSync: false,
    };
  }

  const parsedLocal = args.localCopy
    ? listeningLocalRecoverySchema.safeParse(args.localCopy)
    : null;
  const localCopy = parsedLocal?.success ? parsedLocal.data : null;

  const localMatches =
    localCopy !== null &&
    localCopy.userId === args.userId &&
    localCopy.attemptId === args.attemptId &&
    localCopy.paperRevision === args.paperRevision &&
    localCopy.mediaSequence === args.mediaSequence;

  if (!localMatches || !localCopy) {
    return {
      phase: serverCheckpoint.phase,
      trackIndex: serverCheckpoint.trackIndex,
      mediaAssetId: serverCheckpoint.mediaAssetId,
      offsetMs: serverCheckpoint.offsetMs,
      currentItemId: baseCurrent,
      bookmarkedItemIds: baseBookmarks,
      volume: serverCheckpoint.volume,
      answers: { ...serverAnswers },
      hasPendingAnswers: false,
      pendingAnswerRevision: serverCheckpoint.lastAnswerRevision,
      pendingAnswers: {},
      pendingLock: null,
      needsCheckpointSync: false,
    };
  }

  const serverTrack = serverCheckpoint.trackIndex;
  const serverOffset = serverCheckpoint.offsetMs;
  const localAhead =
    localCopy.trackIndex > serverTrack ||
    (localCopy.trackIndex === serverTrack && localCopy.offsetMs > serverOffset);

  const trackIndex = localAhead ? Math.min(3, Math.max(0, localCopy.trackIndex)) : serverTrack;
  const mediaAssetId = localAhead ? localCopy.mediaAssetId : serverCheckpoint.mediaAssetId;
  const offsetMs = localAhead ? Math.max(0, Math.round(localCopy.offsetMs)) : serverOffset;

  const mergedAnswers: Record<string, SavedTestResponse> = { ...serverAnswers };
  const validPendingAnswers: Record<string, SavedTestResponse> = {};
  const hasPendingAnswers = localCopy.pendingAnswerRevision > serverCheckpoint.lastAnswerRevision;

  // An offline tab can have a larger local counter despite missing a newer server save.
  const serverChanged = localCopy.baseAnswerRevision !== serverCheckpoint.lastAnswerRevision;
  if (hasPendingAnswers) {
    for (const [itemId, value] of Object.entries(localCopy.pendingAnswers)) {
      if (!validItemIds.has(itemId) || (serverChanged && serverAnswers[itemId])) continue;
      mergedAnswers[itemId] = value;
      validPendingAnswers[itemId] = value;
    }
  }

  const localCurrent =
    localCopy.currentItemId && validItemIds.has(localCopy.currentItemId)
      ? localCopy.currentItemId
      : baseCurrent;
  const localBookmarks = localCopy.bookmarkedItemIds.filter((id) => validItemIds.has(id));
  const localTime = Date.parse(localCopy.updatedAt);
  const serverTime = Date.parse(serverCheckpoint.updatedAt);
  const preferLocalUi = Number.isFinite(localTime) && Number.isFinite(serverTime) && localTime > serverTime;

  const validPendingLock =
    localCopy.pendingLock && localCopy.pendingLock.trackIndex === 3
      ? {
          ...localCopy.pendingLock,
          answerRevision: Math.max(localCopy.pendingLock.answerRevision, serverCheckpoint.lastAnswerRevision),
          responses: { ...localCopy.pendingLock.responses, ...mergedAnswers },
        }
      : null;

  const phase: ListeningCheckpoint["phase"] = validPendingLock
    ? "locked"
    : serverCheckpoint.phase === "waiting_play" && localCopy.phase === "waiting_play"
      ? "waiting_play"
      : "interrupted";

  return {
    phase,
    trackIndex,
    mediaAssetId,
    offsetMs,
    currentItemId: preferLocalUi ? localCurrent : baseCurrent,
    bookmarkedItemIds: preferLocalUi ? localBookmarks : baseBookmarks,
    volume: preferLocalUi && localCopy.volume >= 0 && localCopy.volume <= 1 ? localCopy.volume : serverCheckpoint.volume,
    answers: mergedAnswers,
    hasPendingAnswers: hasPendingAnswers && Object.keys(validPendingAnswers).length > 0,
    pendingAnswerRevision: Math.max(serverCheckpoint.lastAnswerRevision, localCopy.pendingAnswerRevision),
    pendingAnswers: validPendingAnswers,
    pendingLock: validPendingLock,
    needsCheckpointSync: localAhead || (hasPendingAnswers && Object.keys(validPendingAnswers).length > 0),
  };
}
