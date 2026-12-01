import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAuthMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const getCompletedAttemptMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: requireAuthMock }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: getSupabaseAdminClientMock }));
vi.mock("@/lib/auth/course-access", () => ({
  getCompletedExerciseVersionAttempt: getCompletedAttemptMock,
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { startVocabGameRoundAction, submitVocabGameResult } from "@/features/exercises/vocab/actions";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_COURSE_ID = "22222222-2222-4222-8222-999999999999";
const EXERCISE_ID = "33333333-3333-4333-8333-333333333333";
const ASSIGNMENT_ID = "44444444-4444-4444-8444-444444444444";
const GROUP_ID = "55555555-5555-4555-8555-555555555555";
const ATTEMPT_ID = "66666666-6666-4666-8666-666666666666";
const CARD_1 = "77777777-7777-4777-8777-777777777771";
const CARD_2 = "77777777-7777-4777-8777-777777777772";
const CARD_3 = "77777777-7777-4777-8777-777777777773";
const FOREIGN_CARD = "88888888-8888-4888-8888-888888888888";

type Row = Record<string, unknown>;

function buildMockAdmin(overrides?: {
  exercise?: Row | null;
  enrollments?: Row[];
  assignment?: Row | null;
  member?: Row | null;
  items?: Row[];
  attempt?: Row | null;
  receipt?: Row | null;
  session?: Row | null;
  rpcError?: { message: string } | null;
}) {
  const writes: Array<{ table: string; op: string; value: unknown }> = [];
  const rpcCalls: Array<{ name: string; params: unknown }> = [];

  const defaultItems: Row[] = [
    {
      id: CARD_1,
      exercise_id: EXERCISE_ID,
      part_id: null,
      stable_key: "c1",
      position: 1,
      item_kind: "study_card",
      prompt: null,
      content: { kind: "study_card", headword: "apple", meaningVi: "táo", ipa: "/ˈæp.əl/" },
      source_ref: null,
    },
    {
      id: CARD_2,
      exercise_id: EXERCISE_ID,
      part_id: null,
      stable_key: "c2",
      position: 2,
      item_kind: "study_card",
      prompt: null,
      content: { kind: "study_card", headword: "book", meaningVi: "sách", ipa: "/bʊk/" },
      source_ref: null,
    },
    {
      id: CARD_3,
      exercise_id: EXERCISE_ID,
      part_id: null,
      stable_key: "c3",
      position: 3,
      item_kind: "study_card",
      prompt: null,
      content: { kind: "study_card", headword: "cat", meaningVi: "mèo", ipa: "/kæt/" },
      source_ref: null,
    },
  ];

  const tables: Record<string, Row[]> = {
    exercises:
      overrides && "exercise" in overrides
        ? overrides.exercise
          ? [overrides.exercise]
          : []
        : [
            {
              id: EXERCISE_ID,
              course_id: COURSE_ID,
              exercise_type: "vocab_deck",
              is_published: true,
              content_revision: 1,
            },
          ],
    enrollments: overrides?.enrollments ?? [
      { id: "enr-1", user_id: USER_ID, course_id: COURSE_ID, status: "active" },
    ],
    classroom_assignments:
      overrides && "assignment" in overrides
        ? overrides.assignment
          ? [overrides.assignment]
          : []
        : [
            {
              id: ASSIGNMENT_ID,
              exercise_id: EXERCISE_ID,
              group_id: GROUP_ID,
              classroom_groups: { course_id: COURSE_ID },
            },
          ],
    classroom_members:
      overrides && "member" in overrides
        ? overrides.member
          ? [overrides.member]
          : []
        : [{ group_id: GROUP_ID, student_id: USER_ID }],
    exercise_items: overrides?.items ?? defaultItems,
    attempts:
      overrides && "attempt" in overrides
        ? overrides.attempt
          ? [overrides.attempt]
          : []
        : [
            {
              id: ATTEMPT_ID,
              user_id: USER_ID,
              exercise_id: EXERCISE_ID,
              course_id: COURSE_ID,
              assignment_id: null,
              submitted_at: null,
              review_unlocked: false,
              exercise_version: 1,
            },
          ],
    exercise_submission_receipts: overrides?.receipt ? [overrides.receipt] : [],
    vocab_game_sessions:
      overrides && "session" in overrides
        ? overrides.session
          ? [overrides.session]
          : []
        : [],
  };

  const db = {
    rpc: vi.fn(async (name: string, params: Record<string, unknown>) => {
      rpcCalls.push({ name, params });
      if (overrides?.rpcError) return { data: null, error: overrides.rpcError };
      return { data: params.p_result, error: null };
    }),
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let op = "select";
      let insertedRow: Row | null = null;
      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          rows = rows.filter((r) => r[col] === val);
          return builder;
        },
        order(col: string) {
          rows.sort((a, b) => String(a[col]).localeCompare(String(b[col])));
          return builder;
        },
        insert(val: Row) {
          op = "insert";
          insertedRow = { id: ATTEMPT_ID, ...val };
          writes.push({ table, op, value: val });
          return builder;
        },
        upsert(val: unknown) {
          op = "upsert";
          writes.push({ table, op, value: val });
          return builder;
        },
        update(val: unknown) {
          op = "update";
          writes.push({ table, op, value: val });
          return builder;
        },
        single: async () => ({ data: op === "insert" ? insertedRow : rows[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then(resolve: (value: unknown) => unknown) {
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return builder;
    },
  };

  return { db, writes, rpcCalls };
}

describe("vocab game server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthMock.mockResolvedValue({ id: USER_ID, role: "student" });
    getCompletedAttemptMock.mockResolvedValue(null);
  });

  it("propagates auth redirects before accessing Supabase", async () => {
    requireAuthMock.mockRejectedValue(new Error("REDIRECT"));
    await expect(
      startVocabGameRoundAction({ exerciseId: EXERCISE_ID, gameMode: "choose_meaning" }),
    ).rejects.toThrow("REDIRECT");
    await expect(
      submitVocabGameResult({
        attemptId: ATTEMPT_ID,
        responses: [{ exerciseItemId: CARD_1, text: "apple" }],
      }),
    ).rejects.toThrow("REDIRECT");
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });

  it("rejects empty cardIds, unenrolled students, mismatched assignment courses, and foreign cardIds", async () => {
    const emptyRes = await startVocabGameRoundAction({
      exerciseId: EXERCISE_ID,
      gameMode: "choose_meaning",
      cardIds: [],
    });
    expect(emptyRes).toEqual({ ok: false, error: "Invalid vocabulary round request." });

    const unenrolled = buildMockAdmin({ enrollments: [] });
    getSupabaseAdminClientMock.mockReturnValue(unenrolled.db);
    expect(
      await startVocabGameRoundAction({ exerciseId: EXERCISE_ID, gameMode: "choose_meaning" }),
    ).toEqual({ ok: false, error: "You are not enrolled in this course." });

    const wrongCourseAssign = buildMockAdmin({
      assignment: {
        id: ASSIGNMENT_ID,
        exercise_id: EXERCISE_ID,
        group_id: GROUP_ID,
        classroom_groups: { course_id: OTHER_COURSE_ID },
      },
    });
    getSupabaseAdminClientMock.mockReturnValue(wrongCourseAssign.db);
    expect(
      await startVocabGameRoundAction({
        exerciseId: EXERCISE_ID,
        assignmentId: ASSIGNMENT_ID,
        gameMode: "choose_meaning",
      }),
    ).toEqual({ ok: false, error: "Assignment unavailable." });

    const foreignCards = buildMockAdmin();
    getSupabaseAdminClientMock.mockReturnValue(foreignCards.db);
    expect(
      await startVocabGameRoundAction({
        exerciseId: EXERCISE_ID,
        gameMode: "type_word",
        cardIds: [FOREIGN_CARD],
      }),
    ).toEqual({ ok: false, error: "Invalid vocabulary cards selected." });
    expect(foreignCards.writes).toEqual([]);
  });

  it("blocks undersized cardIds before first completion and allows missed-card retry after completion", async () => {
    const { db, writes } = buildMockAdmin();
    getSupabaseAdminClientMock.mockReturnValue(db);

    const blocked = await startVocabGameRoundAction({
      exerciseId: EXERCISE_ID,
      gameMode: "type_word",
      cardIds: [CARD_1],
    });
    expect(blocked).toEqual({
      ok: false,
      error: "Select at least 3 card(s) to complete a full round first.",
    });
    expect(writes).toEqual([]);

    getCompletedAttemptMock.mockResolvedValue({
      firstAttemptId: ATTEMPT_ID,
      latestAttemptId: ATTEMPT_ID,
      completedAt: "2026-11-29T00:00:00Z",
    });
    const allowedRetry = await startVocabGameRoundAction({
      exerciseId: EXERCISE_ID,
      gameMode: "type_word",
      cardIds: [CARD_1],
    });
    expect(allowedRetry).toMatchObject({
      ok: true,
      eligible: true,
      gameMode: "type_word",
      prompts: [{ exerciseItemId: CARD_1, meaningVi: "táo" }],
    });
    expect(JSON.stringify(allowedRetry)).not.toContain("apple");
  });

  it("returns ineligibility without DB writes when choose_meaning has < 2 distinct meanings and hides expected answers in prompts", async () => {
    const singleMeaning = buildMockAdmin({
      items: [
        {
          id: CARD_1,
          exercise_id: EXERCISE_ID,
          part_id: null,
          stable_key: "c1",
          position: 1,
          item_kind: "study_card",
          prompt: null,
          content: { kind: "study_card", headword: "apple", meaningVi: "táo" },
          source_ref: null,
        },
      ],
    });
    getSupabaseAdminClientMock.mockReturnValue(singleMeaning.db);

    const ineligible = await startVocabGameRoundAction({
      exerciseId: EXERCISE_ID,
      gameMode: "choose_meaning",
    });
    expect(ineligible).toMatchObject({ ok: true, eligible: false });
    expect(singleMeaning.writes).toEqual([]);

    const eligibleDb = buildMockAdmin();
    getSupabaseAdminClientMock.mockReturnValue(eligibleDb.db);
    const started = await startVocabGameRoundAction({
      exerciseId: EXERCISE_ID,
      gameMode: "choose_meaning",
    });
    expect(started).toMatchObject({ ok: true, eligible: true, gameMode: "choose_meaning" });
    expect(JSON.stringify(started)).not.toContain("correctMeaningVi");
    expect(JSON.stringify(started)).not.toContain("optionMappings");
    expect(eligibleDb.writes.map((w) => w.table)).toEqual(["attempts", "vocab_game_sessions"]);
  });

  it("grades both modes server-side, commits atomically via commit_vocab_game_submission RPC, and handles replay & failures", async () => {
    // 1. Choose meaning via atomic RPC
    const chooseDb = buildMockAdmin({
      session: {
        attempt_id: ATTEMPT_ID,
        user_id: USER_ID,
        exercise_id: EXERCISE_ID,
        game_mode: "choose_meaning",
        prompt_item_ids: [CARD_1, CARD_2],
        option_mappings: {
          [CARD_1]: { "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1": CARD_1, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2": CARD_2 },
          [CARD_2]: { "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1": CARD_1, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2": CARD_2 },
        },
      },
    });
    getSupabaseAdminClientMock.mockReturnValue(chooseDb.db);

    // Missing prompt rejected before RPC
    const incomplete = await submitVocabGameResult({
      attemptId: ATTEMPT_ID,
      responses: [{ exerciseItemId: CARD_1, selectedOptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1" }],
    });
    expect(incomplete).toEqual({ ok: false, error: "Complete every prompt in this round before submitting." });
    expect(chooseDb.rpcCalls).toEqual([]);

    const chooseRes = await submitVocabGameResult({
      attemptId: ATTEMPT_ID,
      responses: [
        { exerciseItemId: CARD_1, selectedOptionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1" },
        { exerciseItemId: CARD_2, selectedOptionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1" },
      ],
    });
    expect(chooseRes).toMatchObject({ ok: true, attemptId: ATTEMPT_ID, score: 1, maxScore: 2 });
    expect(chooseDb.writes).toEqual([]);
    expect(chooseDb.rpcCalls).toHaveLength(1);
    expect(chooseDb.rpcCalls[0].name).toBe("commit_vocab_game_submission");

    // 2. Type word + RPC error hides answers
    const typeErrorDb = buildMockAdmin({
      session: {
        attempt_id: ATTEMPT_ID,
        user_id: USER_ID,
        exercise_id: EXERCISE_ID,
        game_mode: "type_word",
        prompt_item_ids: [CARD_1],
        option_mappings: {},
      },
      rpcError: { message: "db failure" },
    });
    getSupabaseAdminClientMock.mockReturnValue(typeErrorDb.db);
    const failed = await submitVocabGameResult({
      attemptId: ATTEMPT_ID,
      responses: [{ exerciseItemId: CARD_1, text: "apple" }],
    });
    expect(failed).toEqual({ ok: false, error: "Could not save your vocabulary round." });
    expect(JSON.stringify(failed)).not.toContain("apple");

    // 3. Receipt replay on already submitted unlocked attempt
    const replayReceipt = {
      ok: true,
      attemptId: ATTEMPT_ID,
      score: 1,
      maxScore: 1,
      items: [{ exerciseItemId: CARD_1, isCorrect: true, score: 1, expectedLabel: "apple", acceptedAnswers: ["apple"] }],
    };
    const replayDb = buildMockAdmin({
      attempt: {
        id: ATTEMPT_ID,
        user_id: USER_ID,
        exercise_id: EXERCISE_ID,
        course_id: COURSE_ID,
        assignment_id: null,
        submitted_at: "2026-11-29T00:00:00Z",
        review_unlocked: true,
        exercise_version: 1,
      },
      receipt: { submission_id: ATTEMPT_ID, result: replayReceipt },
    });
    getSupabaseAdminClientMock.mockReturnValue(replayDb.db);
    expect(
      await submitVocabGameResult({
        attemptId: ATTEMPT_ID,
        responses: [{ exerciseItemId: CARD_1, text: "wrong" }],
      }),
    ).toEqual(replayReceipt);
    expect(replayDb.rpcCalls).toEqual([]);
  });

  it("does not grade an open round with cards from a newer deck revision", async () => {
    const revised = buildMockAdmin({
      exercise: { id: EXERCISE_ID, course_id: COURSE_ID, exercise_type: "vocab_deck", is_published: true, content_revision: 2 },
      session: {
        attempt_id: ATTEMPT_ID, user_id: USER_ID, exercise_id: EXERCISE_ID,
        game_mode: "type_word", prompt_item_ids: [CARD_1], option_mappings: {},
      },
    });
    getSupabaseAdminClientMock.mockReturnValue(revised.db);

    await expect(submitVocabGameResult({
      attemptId: ATTEMPT_ID,
      responses: [{ exerciseItemId: CARD_1, text: "apple" }],
    })).resolves.toEqual({ ok: false, error: "This deck was updated after your round started. Start a new round." });
    expect(revised.rpcCalls).toEqual([]);
  });
});
