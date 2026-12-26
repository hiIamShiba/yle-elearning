import { describe, expect, it, vi } from "vitest";
import {
  createTimedSyncCoordinator,
  type ResponsePayloadEntry,
  type TimedSaveStatus,
  type TimedSyncCoordinatorDeps,
} from "@/features/exercises/test-runner/sync-coordinator";
import type {
  FinalizedTimedTestResult,
  FinalizeTimedTestResult,
  SaveTimedAnswersResult,
  SavedTestResponse,
} from "@/features/exercises/test-runner/types";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFinalizedResult(attemptId = "att-1"): FinalizedTimedTestResult {
  return {
    ok: true,
    attemptId,
    finalizationReason: "manual",
    score: 1,
    maxScore: 1,
    answeredCount: 1,
    unansweredCount: 0,
    items: [],
  };
}

function setupCoordinator(overrides: Partial<TimedSyncCoordinatorDeps> = {}) {
  const saveStatuses: TimedSaveStatus[] = [];
  const submittingStates: boolean[] = [];
  const actionErrors: Array<string | null> = [];
  const conflicts: Array<{ answers: Record<string, SavedTestResponse>; error: string }> = [];
  const onSuperseded = vi.fn();
  const results: FinalizedTimedTestResult[] = [];
  let editRevision = 0;
  let entries: ResponsePayloadEntry[] = [{ exerciseItemId: "item-1", optionId: "opt-a" }];

  const saveMock = vi.fn<TimedSyncCoordinatorDeps["save"]>().mockResolvedValue({
    ok: true,
    status: "saved",
    savedAt: "2026-12-12T00:00:00.000Z",
  });
  const finalizeMock = vi
    .fn<TimedSyncCoordinatorDeps["finalize"]>()
    .mockResolvedValue(makeFinalizedResult());
  const clearAutosaveTimer = vi.fn();

  const deps: TimedSyncCoordinatorDeps = {
    getEditRevision: () => editRevision,
    getPayloadEntries: () => entries,
    clearAutosaveTimer,
    save: saveMock,
    finalize: finalizeMock,
    onSaveStatus: (status) => saveStatuses.push(status),
    onSubmittingChange: (submitting) => submittingStates.push(submitting),
    onActionError: (error) => actionErrors.push(error),
    onConflict: (answers, error) => conflicts.push({ answers, error }),
    onSuperseded,
    onResult: (result) => results.push(result),
    ...overrides,
  };

  const coordinator = createTimedSyncCoordinator(deps);
  // Simulate an unsaved user edit made after attempt start.
  editRevision = 1;
  return {
    coordinator,
    saveMock,
    finalizeMock,
    clearAutosaveTimer,
    saveStatuses,
    submittingStates,
    actionErrors,
    conflicts,
    onSuperseded,
    results,
    setEditRevision: (next: number) => {
      editRevision = next;
    },
    setEntries: (next: ResponsePayloadEntry[]) => {
      entries = next;
    },
  };
}

describe("createTimedSyncCoordinator", () => {
  it("locks digital Reading on the accepted snapshot without submitting or replaying a late edit", async () => {
    const onLocked = vi.fn();
    const { coordinator, saveMock, finalizeMock } = setupCoordinator({ onLocked });
    const answers = { "item-1": { optionId: "opt-b" } };
    saveMock.mockResolvedValueOnce({ ok: true, status: "expired", answers });
    await coordinator.checkDeadline("att-1");
    expect(saveMock).toHaveBeenCalledWith({ attemptId: "att-1", responses: [] });
    expect(onLocked).toHaveBeenCalledWith(answers);
    expect(finalizeMock).not.toHaveBeenCalled();
  });

  it("does not auto-submit when the server reports expiry during an ordinary digital save", async () => {
    const onLocked = vi.fn();
    const { coordinator, saveMock, finalizeMock } = setupCoordinator({ onLocked });
    saveMock.mockResolvedValueOnce({ ok: true, status: "expired", answers: {} });
    await coordinator.persist("att-1");
    expect(onLocked).toHaveBeenCalledWith({});
    expect(finalizeMock).not.toHaveBeenCalled();
  });

  it("checks the cutoff after an in-flight save without replaying edits queued behind it", async () => {
    const onLocked = vi.fn();
    const { coordinator, saveMock, finalizeMock, setEditRevision } = setupCoordinator({ onLocked });
    const pending = createDeferred<SaveTimedAnswersResult>();
    const accepted = { "item-1": { optionId: "opt-a" } };
    saveMock.mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ ok: true, status: "expired", answers: accepted });

    const saving = coordinator.persist("att-1");
    setEditRevision(2);
    const deadline = coordinator.checkDeadline("att-1");
    expect(saveMock).toHaveBeenCalledTimes(1);
    pending.resolve({ ok: true, status: "saved", savedAt: "2026-12-12T00:00:00.000Z" });
    await Promise.all([saving, deadline]);

    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(saveMock).toHaveBeenLastCalledWith({ attemptId: "att-1", responses: [] });
    expect(onLocked).toHaveBeenCalledWith(accepted);
    expect(finalizeMock).not.toHaveBeenCalled();
  });

  it("keeps probe retries separate from answer saves and submits the locked snapshot only", async () => {
    const onDeadlineCheckError = vi.fn();
    const onLocked = vi.fn();
    const { coordinator, saveMock, saveStatuses, finalizeMock } = setupCoordinator({ onDeadlineCheckError, onLocked });
    saveMock.mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({ ok: true, status: "saved", savedAt: "2026-12-12T00:00:00.000Z" })
      .mockResolvedValueOnce({ ok: true, status: "expired", answers: {} });

    await coordinator.checkDeadline("att-1");
    expect(onDeadlineCheckError).toHaveBeenLastCalledWith(true);
    await coordinator.checkDeadline("att-1");
    expect(onDeadlineCheckError).toHaveBeenLastCalledWith(false);
    expect(onLocked).not.toHaveBeenCalled();
    expect(saveStatuses).toEqual([]);
    await coordinator.persist("att-1");
    await coordinator.finalize("att-1", "manual");
    expect(saveMock).toHaveBeenCalledTimes(2);
    expect(finalizeMock).not.toHaveBeenCalled();

    await coordinator.checkDeadline("att-1");
    expect(onLocked).toHaveBeenCalledWith({});
    await coordinator.finalize("att-1", "manual");
    expect(finalizeMock).toHaveBeenCalledWith({ attemptId: "att-1", reason: "manual", responses: undefined });
    expect(saveMock.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ attemptId: "att-1", responses: [] }]));
  });

  it("retries a correction made while an older matching choice was rejected", async () => {
    const harness = setupCoordinator();
    const pending = createDeferred<SaveTimedAnswersResult>();
    harness.saveMock.mockReturnValueOnce(pending.promise);
    const saving = harness.coordinator.persist("att-1");
    const correction = [{ exerciseItemId: "item-1", optionId: "opt-b" }];
    harness.setEntries(correction);
    harness.setEditRevision(2);
    pending.resolve({
      ok: false,
      conflict: true,
      error: "Option already used",
      answers: { "item-2": { optionId: "opt-a" } },
    });
    await saving;

    expect(harness.conflicts).toEqual([]);
    expect(harness.saveMock).toHaveBeenCalledTimes(2);
    expect(harness.saveMock).toHaveBeenLastCalledWith({ attemptId: "att-1", responses: correction });
    expect(harness.saveStatuses.at(-1)).toBe("saved");
  });

  it("reports a conflict for the current edit without retrying", async () => {
    const harness = setupCoordinator();
    const answers = { "item-2": { optionId: "opt-a" } };
    const error = "Option already used";
    harness.saveMock.mockResolvedValueOnce({ ok: false, conflict: true, answers, error });
    await harness.coordinator.persist("att-1");
    expect(harness.conflicts).toEqual([{ answers, error }]);
    expect(harness.saveMock).toHaveBeenCalledTimes(1);
  });

  it("awaits an in-flight autosave before manual finalize and ignores stale save conflicts/errors", async () => {
    const deferredSave = createDeferred<SaveTimedAnswersResult>();
    const harness = setupCoordinator({
      save: () => deferredSave.promise,
    });

    const persistPromise = harness.coordinator.persist("att-1");
    expect(harness.saveStatuses).toEqual(["saving"]);

    // User fixes answers and clicks Submit while the older autosave is still in flight.
    harness.setEntries([{ exerciseItemId: "item-1", optionId: "opt-b" }]);
    const finalizePromise = harness.coordinator.finalize("att-1", "manual");

    expect(harness.clearAutosaveTimer).toHaveBeenCalledTimes(1);
    expect(harness.finalizeMock).not.toHaveBeenCalled();

    // Even if the older autosave returns a conflict, it must be ignored once finalizing starts.
    deferredSave.resolve({
      ok: false,
      conflict: true,
      error: "Stale conflict",
      answers: { "item-1": { optionId: "opt-a" } },
    });

    await Promise.all([persistPromise, finalizePromise]);

    expect(harness.conflicts).toEqual([]);
    expect(harness.saveStatuses).not.toContain("error");
    expect(harness.finalizeMock).toHaveBeenCalledTimes(1);
    expect(harness.finalizeMock).toHaveBeenCalledWith({
      attemptId: "att-1",
      reason: "manual",
      responses: [{ exerciseItemId: "item-1", optionId: "opt-b" }],
    });
    expect(harness.results).toHaveLength(1);
    expect(harness.submittingStates).toEqual([true, false]);
  });

  it.each(["returned", "thrown"])("allows retry after an in-flight save and submit both fail (%s)", async (failure) => {
    const harness = setupCoordinator();
    const save = createDeferred<SaveTimedAnswersResult>();
    harness.saveMock.mockReturnValueOnce(save.promise);
    if (failure === "returned") {
      harness.finalizeMock.mockResolvedValueOnce({ ok: false, error: "Submission failed" });
    } else {
      harness.finalizeMock.mockRejectedValueOnce(new Error("Offline"));
    }
    const pending = harness.coordinator.persist("att-1");
    harness.setEditRevision(2);
    const latest = [{ exerciseItemId: "item-1", optionId: "opt-b" }];
    harness.setEntries(latest);
    const submission = harness.coordinator.finalize("att-1", "manual");
    save.resolve({ ok: false, error: "Save failed" });
    await Promise.all([pending, submission]);

    expect(harness.saveStatuses.at(-1)).toBe("error");
    expect(harness.submittingStates.at(-1)).toBe(false);
    await harness.coordinator.persist("att-1");
    expect(harness.saveMock).toHaveBeenLastCalledWith({ attemptId: "att-1", responses: latest });
    expect(harness.saveStatuses.at(-1)).toBe("saved");
  });

  it.each(["returned", "thrown"])("allows retry after an in-flight save and expired finalize both fail (%s)", async (failure) => {
    const harness = setupCoordinator();
    const save = createDeferred<SaveTimedAnswersResult>();
    harness.saveMock.mockReturnValueOnce(save.promise);
    if (failure === "returned") {
      harness.finalizeMock.mockResolvedValueOnce({ ok: false, error: "Only an elapsed timed deadline can trigger expiry." });
    } else {
      harness.finalizeMock.mockRejectedValueOnce(new Error("Offline"));
    }

    const pending = harness.coordinator.persist("att-1");
    const latest = [{ exerciseItemId: "item-1", optionId: "opt-b" }];
    harness.setEditRevision(2);
    harness.setEntries(latest);
    const submission = harness.coordinator.finalize("att-1", "expired");
    save.resolve({ ok: false, error: "Save failed" });
    await Promise.all([pending, submission]);

    expect(harness.saveStatuses.at(-1)).toBe("error");
    expect(harness.submittingStates.at(-1)).toBe(false);
    await harness.coordinator.persist("att-1");
    expect(harness.saveMock).toHaveBeenLastCalledWith({ attemptId: "att-1", responses: latest });
    expect(harness.saveStatuses.at(-1)).toBe("saved");
  });

  it("keeps a confirmed save when only submission fails", async () => {
    const harness = setupCoordinator();
    harness.finalizeMock.mockResolvedValueOnce({ ok: false, error: "Submission failed" });
    await Promise.all([
      harness.coordinator.persist("att-1"),
      harness.coordinator.finalize("att-1", "manual"),
    ]);
    expect(harness.saveStatuses.at(-1)).toBe("saved");
    expect(harness.actionErrors.at(-1)).toBe("Submission failed");
  });

  it("triggers expiry finalization automatically when save reports expired without deadlocking", async () => {
    const expiredResult: FinalizedTimedTestResult = {
      ...makeFinalizedResult("att-1"),
      finalizationReason: "expired",
    };
    const harness = setupCoordinator();
    harness.saveMock.mockResolvedValueOnce({
      ok: true,
      status: "expired",
    });
    harness.finalizeMock.mockResolvedValueOnce(expiredResult);

    await harness.coordinator.persist("att-1");

    expect(harness.saveStatuses).toEqual(["saving", "idle"]);
    expect(harness.finalizeMock).toHaveBeenCalledTimes(1);
    expect(harness.finalizeMock).toHaveBeenCalledWith({
      attemptId: "att-1",
      reason: "expired",
      responses: undefined,
    });
    expect(harness.results).toEqual([expiredResult]);
  });

  it("invokes onSuperseded and invalidates the old session on save or finalize superseding", async () => {
    const supersededMsg = "This exercise was updated after your attempt started. Start a new attempt.";
    const deferredSave = createDeferred<SaveTimedAnswersResult>();
    const harnessA = setupCoordinator({
      save: () => deferredSave.promise,
    });

    const p1 = harnessA.coordinator.persist("att-old");
    deferredSave.resolve({ ok: false, superseded: true, error: supersededMsg });
    await p1;

    expect(harnessA.onSuperseded).toHaveBeenCalledTimes(1);

    // Also test finalize returning superseded and ignoring any delayed response from an old session.
    const deferredFinalize = createDeferred<FinalizeTimedTestResult>();
    const harnessB = setupCoordinator({
      finalize: () => deferredFinalize.promise,
    });

    const f1 = harnessB.coordinator.finalize("att-old", "manual");
    deferredFinalize.resolve({ ok: false, superseded: true, error: supersededMsg });
    await f1;

    expect(harnessB.onSuperseded).toHaveBeenCalledTimes(1);
    expect(harnessB.results).toEqual([]);
  });

  it("suppresses stale superseded callbacks after bumpSession and unblocks saves for the new session", async () => {
    const supersededMsg = "This exercise was updated after your attempt started. Start a new attempt.";
    const staleSave = createDeferred<SaveTimedAnswersResult>();
    const staleFinalize = createDeferred<FinalizeTimedTestResult>();
    let saveCalls = 0;
    const harness = setupCoordinator({
      save: async () => {
        saveCalls += 1;
        if (saveCalls === 1) return staleSave.promise;
        return { ok: true, status: "saved", savedAt: "2026-12-12T00:00:02.000Z" };
      },
      finalize: () => staleFinalize.promise,
    });

    const p1 = harness.coordinator.persist("att-old");
    harness.coordinator.bumpSession();
    harness.setEditRevision(2);

    // New session persist runs immediately without waiting on the aborted session's saveInFlight.
    await harness.coordinator.persist("att-new");
    expect(saveCalls).toBe(2);
    expect(harness.saveStatuses.at(-1)).toBe("saved");

    staleSave.resolve({ ok: false, superseded: true, error: supersededMsg });
    await p1;
    expect(harness.onSuperseded).not.toHaveBeenCalled();

    const f1 = harness.coordinator.finalize("att-new", "manual");
    harness.coordinator.bumpSession();
    staleFinalize.resolve({ ok: false, superseded: true, error: supersededMsg });
    await f1;
    expect(harness.onSuperseded).not.toHaveBeenCalled();
  });

  it("re-runs save when editRevision advances while a save is in flight", async () => {
    const firstSave = createDeferred<SaveTimedAnswersResult>();
    let callCount = 0;
    const harness = setupCoordinator({
      save: async () => {
        callCount += 1;
        if (callCount === 1) return firstSave.promise;
        return { ok: true, status: "saved", savedAt: "2026-12-12T00:00:02.000Z" };
      },
    });

    const persistPromise = harness.coordinator.persist("att-1");
    harness.setEditRevision(2);
    harness.setEntries([{ exerciseItemId: "item-1", optionId: "opt-c" }]);

    firstSave.resolve({ ok: true, status: "saved", savedAt: "2026-12-12T00:00:01.000Z" });
    await persistPromise;

    expect(callCount).toBe(2);
    expect(harness.saveStatuses).toEqual(["saving", "pending", "saving", "saved"]);
  });

  it("skips redundant saves when editRevision has not changed since the last saved snapshot, but retries after an error", async () => {
    const harness = setupCoordinator();
    // Initial editRevision is 1, so first bump editRevision to simulate a user edit.
    harness.setEditRevision(2);
    await harness.coordinator.persist("att-1");
    expect(harness.saveMock).toHaveBeenCalledTimes(1);

    // Flushing again with no new edits is a no-op.
    await harness.coordinator.persist("att-1");
    expect(harness.saveMock).toHaveBeenCalledTimes(1);

    // If a new edit fails to save, retrying at the same revision still runs.
    harness.setEditRevision(3);
    harness.saveMock.mockResolvedValueOnce({ ok: false, error: "Network error" });
    await harness.coordinator.persist("att-1");
    expect(harness.saveMock).toHaveBeenCalledTimes(2);
    expect(harness.saveStatuses.at(-1)).toBe("error");

    await harness.coordinator.persist("att-1");
    expect(harness.saveMock).toHaveBeenCalledTimes(3);
    expect(harness.saveStatuses.at(-1)).toBe("saved");
  });
});
