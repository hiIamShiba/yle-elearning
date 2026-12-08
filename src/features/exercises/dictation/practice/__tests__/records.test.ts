import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: vi.fn() }));

import { PracticeRequestError, readPracticeState, toPracticeResult } from "@/features/exercises/dictation/practice/records";

const resultId = "11111111-1111-4111-8111-111111111111";
const exerciseId = "22222222-2222-4222-8222-222222222222";
const sessionId = "33333333-3333-4333-8333-333333333333";
const reviewSessionId = "44444444-4444-4444-8444-444444444444";
const item1 = "55555555-5555-4555-8555-555555555555";
const item2 = "66666666-6666-4666-8666-666666666666";
const item3 = "77777777-7777-4777-8777-777777777777";
const item4 = "88888888-8888-4888-8888-888888888888";

describe("dictation practice records", () => {
  it("maps outcome categories, replay flag, and review metadata in toPracticeResult", () => {
    const baseRecord = {
      id: resultId,
      exercise_id: exerciseId,
      session_id: sessionId,
      finished_at: "2026-12-07T10:00:00Z",
      transcript_opened_at: "2026-12-07T09:55:00Z",
      summary: {
        total: 4,
        firstExact: 1,
        corrected: 1,
        revealed: 1,
        unresolved: 1,
        transcriptOpenedBeforeFirstCheck: true,
        items: [
          { itemId: item1, position: 1, outcome: "first_exact" as const, correctedAfterReplay: false },
          { itemId: item2, position: 2, outcome: "corrected" as const, correctedAfterReplay: true },
          { itemId: item3, position: 3, outcome: "revealed" as const, correctedAfterReplay: false },
          { itemId: item4, position: 4, outcome: "unresolved" as const, correctedAfterReplay: false },
        ],
      },
    };

    expect(toPracticeResult(baseRecord)).toEqual({
      attemptId: resultId,
      exerciseId,
      sessionId,
      reviewAttemptId: null,
      firstCheckMatches: 1,
      laterCorrections: 1,
      revealed: 1,
      unresolved: 1,
      total: 4,
      transcriptOpenedAt: "2026-12-07T09:55:00Z",
      transcriptOpenedBeforeFirstCheck: true,
      finishedAt: "2026-12-07T10:00:00Z",
      items: [
        { itemId: item1, position: 1, outcome: "first-check-match", correctedAfterReplay: false },
        { itemId: item2, position: 2, outcome: "later-correction", correctedAfterReplay: true },
        { itemId: item3, position: 3, outcome: "revealed", correctedAfterReplay: false },
        { itemId: item4, position: 4, outcome: "unresolved", correctedAfterReplay: false },
      ],
    });

    const reviewResult = toPracticeResult(baseRecord, {
      session: {
        id: reviewSessionId,
        exercise_id: exerciseId,
        content_revision: 1,
        active_tab: "dictation",
        active_item_id: item2,
        revision: 4,
        transcript_opened_at: null,
        finished_at: "2026-12-07T11:00:00Z",
        review_result_id: resultId,
      },
      summary: {
        total: 3,
        firstExact: 2,
        corrected: 1,
        revealed: 0,
        unresolved: 0,
        transcriptOpenedBeforeFirstCheck: false,
        items: [
          { itemId: item2, position: 2, outcome: "first_exact" as const, correctedAfterReplay: false },
          { itemId: item3, position: 3, outcome: "corrected" as const, correctedAfterReplay: true },
          { itemId: item4, position: 4, outcome: "first_exact" as const, correctedAfterReplay: false },
        ],
      },
    });

    expect(reviewResult).toMatchObject({
      attemptId: resultId,
      sessionId: reviewSessionId,
      reviewAttemptId: resultId,
      firstCheckMatches: 2,
      laterCorrections: 1,
      revealed: 0,
      unresolved: 0,
      total: 3,
      transcriptOpenedAt: null,
      transcriptOpenedBeforeFirstCheck: false,
      finishedAt: "2026-12-07T11:00:00Z",
    });
  });

  it("maps domain RPC errors to typed PracticeRequestError instances", () => {
    expect(() => readPracticeState(null, { message: "stale_revision", code: "PT409" })).toThrowError(
      new PracticeRequestError("Your saved practice changed. Reload to see the latest version.", "conflict"),
    );
    expect(() => readPracticeState(null, { message: "unresolved_lines", code: "P0001" })).toThrowError(
      new PracticeRequestError("Confirm that you want to finish with unresolved sentences.", "unresolved"),
    );
    expect(() => readPracticeState(null, { message: "sentence_sealed", code: "P0001" })).toThrowError(PracticeRequestError);
    expect(() => readPracticeState(null, { message: "reveal_unavailable", code: "P0001" })).toThrowError(PracticeRequestError);
  });
});
