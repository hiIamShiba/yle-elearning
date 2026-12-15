import { describe, expect, it } from "vitest";
import { finalizeTimedAttempt } from "@/features/exercises/test-runner/lifecycle";

function makeConflictMockAdmin() {
  function ownerFilter(query: { maybeSingle: () => Promise<unknown> }) {
    return {
      eq(column: string, value: string) {
        expect([column, value]).toEqual(["user_id", "user-1"]);
        return query;
      },
    };
  }

  const attemptsTable = {
    select: () => ({
      eq: () => ownerFilter({
        maybeSingle: async () => ({
          data: {
            id: "att-1",
            user_id: "user-1",
            exercise_id: "ex-1",
            course_id: "course-1",
            assignment_id: null,
            started_at: "2026-12-12T00:00:00.000Z",
            expires_at: "2026-12-12T01:00:00.000Z",
            submitted_at: null,
            exercise_version: 1,
            metadata: { runner: "timed_test" },
          },
          error: null,
        }),
      }),
    }),
  };

  const receiptsTable = {
    select: () => ({
      eq: () => ownerFilter({
        maybeSingle: async () => ({ data: null, error: null }),
      }),
    }),
  };

  const exercisesTable = {
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: { course_id: "course-1", content_revision: 1, is_published: true },
          error: null,
        }),
      }),
    }),
  };

  const enrollmentsTable = {
    select: () => ({
      eq: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: "enr-1" }, error: null }),
          }),
        }),
      }),
    }),
  };

  const admin = {
    from: (table: string) => {
      if (table === "exercise_submission_receipts") return receiptsTable;
      if (table === "attempts") return attemptsTable;
      if (table === "exercises") return exercisesTable;
      if (table === "enrollments") return enrollmentsTable;
      throw new Error(`Unexpected table query during conflict short-circuit: ${table}`);
    },
    rpc: async (fn: string) => {
      if (fn !== "save_timed_attempt_answers") {
        throw new Error(`Unexpected RPC call during conflict short-circuit: ${fn}`);
      }
      return {
        data: {
          status: "conflict",
          error: "Each option can only be used once in this part.",
          answers: [{ exerciseItemId: "q6", response: { optionId: "opt-b" } }],
        },
        error: null,
      };
    },
  };

  return admin as unknown as Parameters<typeof finalizeTimedAttempt>[0];
}

describe("manual finalize conflict recovery", () => {
  it("returns accepted server answers when manual submit hits a unique-bank conflict", async () => {
    const res = await finalizeTimedAttempt(
      makeConflictMockAdmin(),
      {
        attemptId: "att-1",
        userId: "user-1",
        reason: "manual",
        responses: [
          { exerciseItemId: "q6", optionId: "opt-b" },
          { exerciseItemId: "q7", optionId: "opt-b" },
        ],
      },
      new Date("2026-12-12T00:10:00.000Z"),
    );

    expect(res).toEqual({
      ok: false,
      conflict: true,
      error: "Each option can only be used once in this part.",
      answers: {
        q6: { optionId: "opt-b" },
      },
    });
  });
});
