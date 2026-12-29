import { beforeEach, describe, expect, it, vi } from "vitest";

import { checkPracticeSentence, loadPracticeTranscript, savePracticeDraft } from "@/features/exercises/dictation/practice/actions";
import { getPracticeAvailability, getUnfinishedPractice } from "@/features/exercises/dictation/practice/loader";

vi.mock("server-only", () => ({}));
const { rpc, from, getUser } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), getUser: vi.fn() }));
vi.mock("@/lib/auth/get-user", () => ({ getUser }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: () => ({ rpc, from }) }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ from }) }));

const userId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
const itemId = "33333333-3333-4333-8333-333333333333";
const exerciseId = "44444444-4444-4444-8444-444444444444";
const requestId = "55555555-5555-4555-8555-555555555555";
const unrelatedId = "66666666-6666-4666-8666-666666666666";

const item = {
  exercise_item_id: itemId,
  position: 1,
  draft: "Jasper collects purple shell",
  latest_response: null,
  latest_feedback: null,
  check_count: 0,
  revealed_at: null,
  corrected_after_replay: false,
  first_checked_at: null,
};
const state = {
  session: {
    id: sessionId, exercise_id: exerciseId, content_revision: 2, active_tab: "dictation",
    active_item_id: itemId, revision: 7, transcript_opened_at: null, finished_at: null, review_result_id: null,
  },
  items: [item],
};
const checkInput = { sessionId, itemId, requestId, response: item.draft };

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ id: userId });
});

describe("practice server action boundaries", () => {
  it("does not read the grading key without an authenticated eligible owner", async () => {
    getUser.mockResolvedValueOnce(null);
    expect(await checkPracticeSentence(checkInput)).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValueOnce({ data: null, error: { message: "practice_unavailable", code: "P0001" } });
    expect(await checkPracticeSentence({ ...checkInput, userId: unrelatedId })).toMatchObject({ ok: false });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("mutate_dictation_practice", {
      p_user_id: userId, p_session_id: sessionId, p_operation: "load", p_input: {},
    });
    expect(from).not.toHaveBeenCalled();
  });

  it("rejects an unrelated item and an accidental empty check", async () => {
    rpc.mockResolvedValueOnce({ data: state, error: null });
    expect(await checkPracticeSentence({ ...checkInput, itemId: unrelatedId })).toMatchObject({ ok: false });
    expect(await checkPracticeSentence({ ...checkInput, response: " " })).toMatchObject({ ok: false });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalled();
  });

  it("writes only safe feedback and returns the validated receipt", async () => {
    const secret = "Jasper collects purple shells";
    from.mockReturnValue({ select: () => ({ eq: () => ({
      maybeSingle: async () => ({
        data: { answer: { transcript: secret }, scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true } },
        error: null,
      }),
    }) }) });
    rpc.mockResolvedValueOnce({ data: state, error: null });
    rpc.mockImplementationOnce(async (_, { p_input }) => ({
      error: null,
      data: {
        session: { ...state.session, revision: 8 },
        items: [{ ...item, latest_response: p_input.response, latest_feedback: p_input.feedback, check_count: 1 }],
        feedback: { ...p_input.feedback, expected: [secret] },
      },
    }));

    const result = await checkPracticeSentence(checkInput);
    expect(result).toMatchObject({ ok: true, revision: 8, feedback: { exact: false }, item: { itemId, checkCount: 1 } });
    expect(JSON.stringify(result)).not.toContain(secret);
    const mutation = rpc.mock.calls.at(-1)?.[1];
    expect(mutation.p_input).toMatchObject({ itemId, requestId, contentRevision: 2, response: { text: item.draft, unheard: false } });
    expect(JSON.stringify(mutation)).not.toContain(secret);
  });

  it("denies transcript reads through the practice session boundary", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "practice_unavailable", code: "P0001" } });
    expect(await loadPracticeTranscript({ sessionId })).toMatchObject({ ok: false });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("mutate_dictation_practice", {
      p_user_id: userId, p_session_id: sessionId, p_operation: "transcript", p_input: {},
    });
    expect(from).not.toHaveBeenCalled();
  });

  it("reports an optimistic-lock conflict without retrying a stale draft", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "stale_revision", code: "PT409" } });
    const result = await savePracticeDraft({ sessionId, itemId, draft: "older text", expectedRevision: 6 });
    expect(result).toMatchObject({ ok: false, code: "conflict" });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("mutate_dictation_practice", {
      p_user_id: userId, p_session_id: sessionId, p_operation: "save",
      p_input: { revision: 6, itemId, draft: "older text" },
    });
  });
});

describe("practice catalog availability", () => {
  it("only resumes unfinished personal sessions for the current lesson revision", async () => {
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
      data: [{ exercise_id: exerciseId, content_revision: 2 }, { exercise_id: unrelatedId, content_revision: 1 }],
    };
    from.mockReturnValueOnce(query);
    const lessons = [exerciseId, unrelatedId].map(id => ({ id, content_revision: 2 }));
    await expect(getUnfinishedPractice(lessons)).resolves.toEqual(new Set([exerciseId]));
    expect(from).toHaveBeenCalledWith("dictation_practice_sessions");
    expect(query.eq).toHaveBeenCalledWith("user_id", userId);
    expect(query.is).toHaveBeenCalledWith("finished_at", null);
    expect(query.is).toHaveBeenCalledWith("review_result_id", null);
  });

  it("does not read unfinished sessions when signed out", async () => {
    getUser.mockResolvedValueOnce(null);
    await expect(getUnfinishedPractice([{ id: exerciseId, content_revision: 2 }])).resolves.toEqual(new Set());
    expect(from).not.toHaveBeenCalled();
  });

  it("checks eligible candidates in one read-only call", async () => {
    rpc.mockResolvedValueOnce({ data: [exerciseId], error: null });
    await expect(getPracticeAvailability([exerciseId, unrelatedId, exerciseId])).resolves.toEqual(new Set([exerciseId]));
    expect(rpc).toHaveBeenCalledExactlyOnceWith("dictation_practice_available_ids", {
      p_user_id: userId, p_exercise_ids: [exerciseId, unrelatedId],
    });
  });

  it("surfaces database errors without treating them as disabled preview", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Unavailable", code: "08006" } });
    await expect(getPracticeAvailability([exerciseId])).rejects.toThrow("Could not check dictation practice availability.");
  });
});
