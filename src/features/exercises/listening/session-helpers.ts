import type { ListeningCheckpoint, ListeningLocalRecovery } from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export type PendingLockPayload = NonNullable<ListeningLocalRecovery["pendingLock"]>;

type NavPartLike = {
  partId: string;
  items: readonly { itemId: string }[];
};

export function createInitialLastVisitedByPart(
  parts: readonly NavPartLike[],
  currentItemId: string,
): Record<string, string> {
  const part = parts.find((entry) => entry.items.some((item) => item.itemId === currentItemId));
  return part ? { [part.partId]: currentItemId } : {};
}

export function recordNavigationVisit(
  prev: Readonly<Record<string, string>>,
  parts: readonly NavPartLike[],
  fromItemId: string,
  toItemId: string,
): Record<string, string> {
  const next: Record<string, string> = { ...prev };
  const fromPart = parts.find((entry) => entry.items.some((item) => item.itemId === fromItemId));
  const toPart = parts.find((entry) => entry.items.some((item) => item.itemId === toItemId));
  if (fromPart) {
    next[fromPart.partId] = fromItemId;
  }
  if (toPart) {
    next[toPart.partId] = toItemId;
  }
  return next;
}

export function reconcileLockConflict(args: {
  reason: "stale_owner" | "stale_revision";
  ownerId: string;
  checkpoint: ListeningCheckpoint;
  serverAnswers: Readonly<Record<string, SavedTestResponse>>;
  currentPendingLock: PendingLockPayload;
}): {
  nextPendingLock: PendingLockPayload;
  claimOwnership: boolean;
  nextResponses: Record<string, SavedTestResponse>;
  nextCheckpointRev: number;
  nextAnswerRev: number;
  errorMessage: string;
} {
  const { reason, ownerId, checkpoint, serverAnswers, currentPendingLock } = args;
  const nextCheckpointRev = checkpoint.checkpointRevision;
  const nextAnswerRev = Math.max(currentPendingLock.answerRevision, checkpoint.lastAnswerRevision);

  if (reason === "stale_owner") {
    const nextResponses = { ...currentPendingLock.responses };
    return {
      nextPendingLock: {
        ...currentPendingLock,
        answerRevision: nextAnswerRev,
        responses: nextResponses,
      },
      claimOwnership: true,
      nextResponses,
      nextCheckpointRev,
      nextAnswerRev,
      errorMessage:
        "This test was opened in another browser tab. Retry saving final answers to lock from this tab, or reload to check your status.",
    };
  }

  const nextResponses = {
    ...currentPendingLock.responses,
    ...serverAnswers,
  };
  const needsTakeover = Boolean(checkpoint.activeOwnerId && checkpoint.activeOwnerId !== ownerId);

  return {
    nextPendingLock: {
      ...currentPendingLock,
      answerRevision: nextAnswerRev,
      responses: nextResponses,
    },
    claimOwnership: needsTakeover,
    nextResponses,
    nextCheckpointRev,
    nextAnswerRev,
    errorMessage:
      "Your saved answers changed in another session. Review the updated count and retry saving final answers.",
  };
}
