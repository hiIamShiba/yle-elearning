import type {
  FinalizedTimedTestResult,
  FinalizeTimedTestResult,
  SaveTimedAnswersResult,
  SavedTestResponse,
} from "@/features/exercises/test-runner/types";

export type ResponsePayloadEntry = {
  exerciseItemId: string;
  optionId?: string;
  text?: string;
};

export type TimedSaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

export type TimedSyncCoordinatorDeps = {
  getEditRevision: () => number;
  getPayloadEntries: () => ResponsePayloadEntry[];
  clearAutosaveTimer: () => void;
  save: (input: {
    attemptId: string;
    responses: ResponsePayloadEntry[];
  }) => Promise<SaveTimedAnswersResult>;
  finalize: (input: {
    attemptId: string;
    reason: "manual" | "expired";
    responses?: ResponsePayloadEntry[];
  }) => Promise<FinalizeTimedTestResult>;
  onSaveStatus: (status: TimedSaveStatus) => void;
  onSubmittingChange: (submitting: boolean) => void;
  onActionError: (error: string | null) => void;
  onConflict: (answers: Record<string, SavedTestResponse>, error: string) => void;
  onSuperseded: () => void;
  onLocked?: (answers: Record<string, SavedTestResponse>) => void;
  onResult: (result: FinalizedTimedTestResult) => void;
};

/**
 * Serializes autosave and finalization for an active timed-test attempt so an
 * in-flight autosave cannot overwrite newer answers or clobber state during submit.
 */
export function createTimedSyncCoordinator(initialDeps?: TimedSyncCoordinatorDeps) {
  let currentDeps: TimedSyncCoordinatorDeps | null = initialDeps ?? null;
  let sessionId = 0;
  let finalizing = false;
  let saveInFlight = false;
  let savePromise: Promise<void> | null = null;
  let lastSavedRevision: number | null = initialDeps ? initialDeps.getEditRevision() : null;

  function requireDeps(): TimedSyncCoordinatorDeps {
    if (!currentDeps) {
      throw new Error("TimedSyncCoordinator dependencies are not initialized.");
    }
    return currentDeps;
  }

  function setDeps(nextDeps: TimedSyncCoordinatorDeps) {
    currentDeps = nextDeps;
    if (lastSavedRevision === null) {
      lastSavedRevision = nextDeps.getEditRevision();
    }
  }

  function bumpSession() {
    sessionId += 1;
    finalizing = false;
    saveInFlight = false;
    savePromise = null;
    lastSavedRevision = currentDeps ? currentDeps.getEditRevision() : null;
  }

  async function finalize(attemptId: string, reason: "manual" | "expired"): Promise<void> {
    if (finalizing) return;
    const deps = requireDeps();
    const activeSession = sessionId;
    finalizing = true;
    deps.clearAutosaveTimer();
    deps.onSubmittingChange(true);
    deps.onActionError(null);

    function reportFailure(message: string) {
      finalizing = false;
      const current = requireDeps();
      if (current.getEditRevision() !== lastSavedRevision) {
        current.onSaveStatus("error");
      }
      current.onActionError(message);
    }

    try {
      if (savePromise) {
        await savePromise.catch(() => {});
      }
      if (sessionId !== activeSession) {
        return;
      }

      const activeDeps = requireDeps();
      const res = await activeDeps.finalize({
        attemptId,
        reason,
        responses: reason === "manual" ? activeDeps.getPayloadEntries() : undefined,
      });

      if (sessionId !== activeSession) {
        return;
      }

      const postDeps = requireDeps();
      if (!res.ok) {
        if (res.superseded) {
          bumpSession();
          postDeps.onSuperseded();
        } else if (res.conflict) {
          finalizing = false;
          postDeps.onConflict(res.answers, res.error);
        } else {
          reportFailure(res.error);
        }
        return;
      }

      bumpSession();
      postDeps.onResult(res);
    } catch {
      if (sessionId === activeSession) {
        reportFailure("Could not finalize your test. Please try again.");
      }
    } finally {
      requireDeps().onSubmittingChange(false);
    }
  }

  async function persist(attemptId: string, checkDeadline = false): Promise<void> {
    if (finalizing) return;
    if (saveInFlight) {
      requireDeps().onSaveStatus("pending");
      return;
    }

    const initialRevision = requireDeps().getEditRevision();
    if (!checkDeadline && lastSavedRevision !== null && initialRevision === lastSavedRevision) {
      return;
    }

    const activeSession = sessionId;
    saveInFlight = true;
    let shouldFinalizeExpired = false;

    const run = (async () => {
      try {
        while (true) {
          if (finalizing || sessionId !== activeSession) {
            return;
          }

          const deps = requireDeps();
          const snapshotRevision = deps.getEditRevision();
          // A zero-entry save takes the same attempt lock as the last in-flight write.
          // After the cutoff it returns the server snapshot without resending local edits.
          const entries = checkDeadline ? [] : deps.getPayloadEntries();
          if (!checkDeadline && !entries.length) {
            return;
          }

          deps.onSaveStatus("saving");
          const saved = await deps.save({
            attemptId,
            responses: entries,
          });

          if (sessionId !== activeSession) return;
          const postDeps = requireDeps();
          // Keep a confirmed save if submit fails, without applying stale conflicts.
          if (finalizing && (!saved.ok || saved.status !== "saved")) return;
          if (!saved.ok) {
            if (saved.superseded) {
              bumpSession();
              postDeps.onSuperseded();
            } else if (saved.conflict) {
              // A correction made during this request may already resolve the conflict.
              if (postDeps.getEditRevision() !== snapshotRevision) continue;
              postDeps.onConflict(saved.answers, saved.error);
            } else {
              postDeps.onSaveStatus("error");
            }
            return;
          }

          if (saved.status === "already_finalized") {
            bumpSession();
            postDeps.onResult(saved.result);
            return;
          }

          if (saved.status === "expired") {
            postDeps.onSaveStatus("idle");
            if (saved.answers !== undefined) {
              deps.clearAutosaveTimer();
              postDeps.onLocked?.(saved.answers);
            } else {
              shouldFinalizeExpired = true;
            }
            return;
          }

          if (checkDeadline) return;
          lastSavedRevision = snapshotRevision;
          if (postDeps.getEditRevision() === snapshotRevision) {
            postDeps.onSaveStatus("saved");
            return;
          }
          postDeps.onSaveStatus("pending");
        }
      } catch {
        if (!finalizing && sessionId === activeSession) {
          requireDeps().onSaveStatus("error");
        }
      } finally {
        if (sessionId === activeSession) {
          saveInFlight = false;
        }
      }
    })();

    savePromise = run;
    try {
      await run;
    } finally {
      if (savePromise === run) {
        savePromise = null;
      }
    }

    if (shouldFinalizeExpired && !finalizing && sessionId === activeSession) {
      await finalize(attemptId, "expired");
    }
  }

  return {
    setDeps,
    bumpSession,
    persist: (attemptId: string) => persist(attemptId),
    checkDeadline: (attemptId: string) => persist(attemptId, true),
    finalize,
  };
}
