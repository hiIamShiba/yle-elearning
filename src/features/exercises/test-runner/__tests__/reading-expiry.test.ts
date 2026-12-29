import { describe, expect, it, vi } from "vitest";
import {
  finalizeTimedAttempt,
  loadActiveTimedAttempt,
  saveTimedAttemptAnswers,
  startTimedAttempt,
} from "@/features/exercises/test-runner/lifecycle";

const launch = { exerciseId: "paper", userId: "student", expectedRevision: 1, durationMinutes: 5 };
const now = new Date("2026-12-25T12:05:01Z");
const expired = {
  status: "expired_pending",
  attemptId: "attempt",
  startedAt: "2026-12-25T12:00:00Z",
  expiresAt: "2026-12-25T12:05:00Z",
  durationMinutes: 5,
  answers: [{ exerciseItemId: "q1", response: { optionId: "opt-a" } }],
  digitalReading: true,
};

function mockAdmin(exerciseType = "reading_test", digitalReading = true) {
  const rows: Record<string, unknown> = {
    exercises: {
      id: "paper", course_id: "course", exercise_type: exerciseType, content_revision: 1, is_published: true,
    },
    enrollments: { id: "enrollment" },
    attempts: {
      exercise_id: launch.exerciseId, exercise_version: 1, expires_at: expired.expiresAt,
      metadata: { runner: "timed_test", digitalReading },
    },
    exercise_submission_receipts: null,
  };
  const rpc = vi.fn<() => Promise<{ data: Record<string, unknown>; error: null }>>(async () => ({ data: expired, error: null }));
  const from = vi.fn((table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      maybeSingle: async () => ({ data: rows[table], error: null }),
    };
    return query;
  });
  return { admin: { from, rpc } as unknown as Parameters<typeof startTimedAttempt>[0], from, rpc };
}

describe("digital Listening entry", () => {
  it("rejects Reading papers and disabled Listening before creating an attempt", async () => {
    for (const type of ["reading_test", "listening_test"]) {
      const { admin, rpc } = mockAdmin(type);
      expect(await startTimedAttempt(admin, {
        ...launch, digitalListeningOnly: true, resolveDigitalListening: async () => ({ enabled: false }),
      })).toMatchObject({ ok: false });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it.each([true, false])("rejects an attempt without a digital checkpoint (digital = %s)", async (digitalListening) => {
    const { admin, rpc } = mockAdmin("listening_test");
    rpc.mockResolvedValueOnce({ data: { ...expired, status: "active", digitalListening }, error: null });
    expect(await startTimedAttempt(admin, {
      ...launch, digitalListeningOnly: true, resolveDigitalListening: async () => ({
        enabled: true, mediaSequence: "m", initialMediaAssetId: "m", initialItemId: null, ownerId: "tab",
      }),
    })).toMatchObject(digitalListening ? { ok: false } : { ok: false, superseded: true });
  });
});

describe("digital Reading deadlines", () => {
  it("restores locked answers on reload and a second launch after rollback", async () => {
    const { admin, from, rpc } = mockAdmin();
    const locked = await loadActiveTimedAttempt(admin, launch, now);
    expect(locked).toMatchObject({
      status: "active",
      attempt: {
        digitalReading: true, expired: true, expiresAt: expired.expiresAt,
        answers: { q1: { optionId: "opt-a" } },
      },
    });
    const resumed = await startTimedAttempt(admin, {
      ...launch, durationMinutes: null, resolveReadingMode: async () => "generic",
    }, now);
    expect(resumed).toEqual({ ok: true, state: locked });
    expect(rpc).toHaveBeenLastCalledWith("start_timed_attempt", expect.objectContaining({ p_digital_reading: false }));
    expect(from).not.toHaveBeenCalledWith("answer_keys");
    expect(from).not.toHaveBeenCalledWith("exercise_submission_receipts");
  });

  it("returns the accepted snapshot on a late save and rejects automatic grading", async () => {
    const { admin, from, rpc } = mockAdmin();
    rpc.mockResolvedValueOnce({ data: { ...expired, status: "expired" }, error: null });
    const owner = { userId: launch.userId, attemptId: expired.attemptId };
    expect(await saveTimedAttemptAnswers(admin, {
      ...owner, responses: [{ exerciseItemId: "q1", optionId: "opt-b" }],
    }, now)).toEqual({ ok: true, status: "expired", answers: { q1: { optionId: "opt-a" } } });
    expect(await finalizeTimedAttempt(admin, { ...owner, reason: "expired" }, now)).toMatchObject({ ok: false });
    expect(from).not.toHaveBeenCalledWith("answer_keys");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("blocks invalid papers before launch and never applies Reading mode to Listening", async () => {
    const { admin, rpc } = mockAdmin();
    expect(await startTimedAttempt(admin, {
      ...launch, resolveReadingMode: async () => "invalid",
    }, now)).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();

    const listening = mockAdmin("listening_test");
    listening.rpc.mockResolvedValueOnce({ data: { ...expired, status: "started", digitalReading: false }, error: null });
    const resolveReadingMode = vi.fn(async () => "digital" as const);
    const resolveDigitalListening = vi.fn(async () => ({ enabled: false as const }));
    await startTimedAttempt(listening.admin, { ...launch, resolveReadingMode, resolveDigitalListening }, now);
    expect(resolveReadingMode).not.toHaveBeenCalled();
    expect(resolveDigitalListening).toHaveBeenCalledWith(launch.exerciseId);
    expect(listening.rpc).toHaveBeenCalledWith("start_timed_attempt", expect.objectContaining({ p_digital_reading: false }));
    expect(listening.rpc).not.toHaveBeenCalledWith("start_timed_attempt", expect.objectContaining({ p_digital_listening: true }));

    const reading = mockAdmin("reading_test");
    reading.rpc.mockResolvedValueOnce({ data: { ...expired, status: "started", digitalReading: true, digitalListening: false }, error: null });
    const readingListeningResolver = vi.fn(async () => ({ enabled: false as const }));
    await startTimedAttempt(reading.admin, {
      ...launch,
      resolveReadingMode: async () => "digital" as const,
      resolveDigitalListening: readingListeningResolver,
    }, now);
    expect(readingListeningResolver).not.toHaveBeenCalled();
    expect(reading.rpc).toHaveBeenCalledWith("start_timed_attempt", expect.objectContaining({ p_digital_reading: true }));
    expect(reading.rpc).not.toHaveBeenCalledWith("start_timed_attempt", expect.objectContaining({ p_digital_listening: true }));
  });

  it.each([true, false])("only accepts incoming manual answers at the cutoff on a legacy attempt (digital = %s)", async (digitalReading) => {
    const { admin, rpc } = mockAdmin("reading_test", digitalReading);
    rpc.mockResolvedValueOnce({ data: { ...expired, status: "saved" }, error: null });
    await finalizeTimedAttempt(admin, {
      attemptId: expired.attemptId,
      userId: launch.userId,
      reason: "manual",
      responses: [{ exerciseItemId: "q1", optionId: "opt-b" }],
    }, new Date(expired.expiresAt));
    expect(rpc).toHaveBeenCalledTimes(digitalReading ? 0 : 1);
  });
});
