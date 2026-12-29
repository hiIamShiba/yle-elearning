import { beforeEach, describe, expect, it, vi } from "vitest";

const managedExerciseMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const presignDownloadUrlMock = vi.hoisted(() => vi.fn());
const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
vi.mock("@/features/content/queries", () => ({ managedExercise: managedExerciseMock }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: getSupabaseAdminClientMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("@/lib/media/storage", () => ({ presignDownloadUrl: presignDownloadUrlMock }));

import { loadStaffExercisePreview } from "@/features/preview/loader";

const EX_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";
const SKILL_ID = "33333333-3333-4333-8333-333333333333";
const PART_ID = "44444444-4444-4444-8444-444444444444";
const ITEM_1 = "55555555-5555-4555-8555-555555555551";
const ITEM_2 = "55555555-5555-4555-8555-555555555552";
const ITEM_3 = "55555555-5555-4555-8555-555555555553";
const ASSET_READY = "66666666-6666-4666-8666-666666666661";
const ASSET_PENDING = "66666666-6666-4666-8666-666666666662";
const SEG_READY = "77777777-7777-4777-8777-777777777771";
const SEG_PENDING = "77777777-7777-4777-8777-777777777772";

type Row = Record<string, unknown>;

function makePreviewDb(tables: Record<string, Row[]>) {
  const reads: string[] = [];
  const writes: Array<{ table: string; op: string }> = [];
  const db = {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const builder = {
        select() {
          reads.push(table);
          return builder;
        },
        eq(col: string, val: unknown) {
          rows = rows.filter((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          rows = rows.filter((r) => vals.includes(r[col]));
          return builder;
        },
        order(col: string) {
          rows.sort((a, b) => Number(a[col]) - Number(b[col]));
          return builder;
        },
        insert() {
          writes.push({ table, op: "insert" });
          return builder;
        },
        update() {
          writes.push({ table, op: "update" });
          return builder;
        },
        upsert() {
          writes.push({ table, op: "upsert" });
          return builder;
        },
        delete() {
          writes.push({ table, op: "delete" });
          return builder;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then(resolve: (value: unknown) => unknown) {
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return builder;
    },
  };
  return { db, reads, writes };
}

describe("loadStaffExercisePreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    managedExerciseMock.mockResolvedValue({ profile: { id: "t1", role: "teacher" } });
  });

  it("rejects invalid UUIDs and unauthorized or unknown exercises before reading/writing learner tables", async () => {
    await expect(loadStaffExercisePreview("not-a-uuid")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(managedExerciseMock).not.toHaveBeenCalled();

    managedExerciseMock.mockRejectedValueOnce(new Error("NEXT_NOT_FOUND"));
    await expect(loadStaffExercisePreview(EX_ID)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();

    const { db } = makePreviewDb({
      exercises: [{ id: EX_ID, exercise_type: "unknown_type" }],
    });
    getSupabaseAdminClientMock.mockReturnValue(db);
    await expect(loadStaffExercisePreview(EX_ID)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("loads draft dictation preview, presigns only ready assets, and creates zero learner rows", async () => {
    const { db, reads, writes } = makePreviewDb({
      exercises: [
        {
          id: EX_ID,
          slug: "draft-dict",
          title: "Draft Dictation",
          exercise_type: "dictation",
          instructions: "Listen carefully.",
          difficulty: "B1",
          settings: {},
          is_published: false,
          content_revision: 2,
          course_id: COURSE_ID,
          skill_id: SKILL_ID,
        },
      ],
      courses: [{ id: COURSE_ID, name: "B1 Preliminary" }],
      skills: [{ id: SKILL_ID, name: "Listening" }],
      exercise_parts: [],
      exercise_items: [
        {
          id: ITEM_1,
          exercise_id: EX_ID,
          part_id: null,
          stable_key: null,
          position: 1,
          item_kind: "question",
          prompt: "Item 1",
          content: {},
          source_ref: null,
          media_segment_id: SEG_READY,
        },
        {
          id: ITEM_2,
          exercise_id: EX_ID,
          part_id: null,
          stable_key: null,
          position: 2,
          item_kind: "question",
          prompt: "Item 2",
          content: {},
          source_ref: null,
          media_segment_id: SEG_PENDING,
        },
      ],
      exercise_media_links: [],
      answer_keys: [
        {
          exercise_item_id: ITEM_1,
          answer: { transcript: "First sentence." },
          scoring_config: { mode: "word_accuracy" },
        },
        {
          exercise_item_id: ITEM_2,
          answer: { transcript: "Second sentence." },
          scoring_config: { mode: "word_accuracy" },
        },
      ],
      media_segments: [
        { id: SEG_READY, media_asset_id: ASSET_READY, start_ms: 850, end_ms: 2500 },
        { id: SEG_PENDING, media_asset_id: ASSET_PENDING, start_ms: 0, end_ms: 1500 },
      ],
      media_assets: [
        { id: ASSET_READY, upload_state: "ready", object_key: "courses/b1/LISTENING/draft-dict/audio/a.mp3", duration_ms: 2500 },
        { id: ASSET_PENDING, upload_state: "pending", duration_ms: null },
      ],
    });
    getSupabaseAdminClientMock.mockReturnValue(db);
    presignDownloadUrlMock.mockResolvedValue({
      url: "https://r2.example.test/signed.mp3",
      expiresAt: "2026-11-29T01:00:00Z",
    });

    const preview = await loadStaffExercisePreview(EX_ID);

    expect(preview.exercise.isPublished).toBe(false);
    expect(preview.dictationItems).toHaveLength(2);
    expect(preview.dictationItems[0]).toMatchObject({
      transcript: "First sentence.",
      audioUrl: "https://r2.example.test/signed.mp3",
      mediaAssetId: ASSET_READY,
      expiresAt: "2026-11-29T01:00:00Z",
      startMs: 850,
      endMs: 2500,
      mediaState: "ready",
    });
    expect(preview.dictationItems[1]).toMatchObject({
      transcript: "Second sentence.",
      audioUrl: null,
      expiresAt: null,
      mediaState: "pending",
    });
    expect(reads.filter((table) => table === "media_assets")).toHaveLength(1);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it("loads published structured exercise with exact_option, normalized_text, and self_check key summaries without writes", async () => {
    const { db, writes } = makePreviewDb({
      exercises: [
        {
          id: EX_ID,
          slug: "grammar-check",
          title: "Grammar Check",
          exercise_type: "grammar_bank",
          instructions: null,
          difficulty: "B1",
          settings: { durationMinutes: 15 },
          is_published: true,
          content_revision: 1,
          course_id: COURSE_ID,
          skill_id: SKILL_ID,
        },
      ],
      courses: [{ id: COURSE_ID, name: "B1 Preliminary" }],
      skills: [{ id: SKILL_ID, name: "Grammar" }],
      exercise_parts: [
        {
          id: PART_ID,
          exercise_id: EX_ID,
          part_key: "part-1",
          position: 1,
          title: "Part 1",
          instructions: "Answer all items.",
          stimulus: { kind: "none" },
          metadata: {},
        },
      ],
      exercise_items: [
        {
          id: ITEM_1,
          exercise_id: EX_ID,
          part_id: PART_ID,
          stable_key: "q1",
          position: 1,
          item_kind: "question",
          prompt: "Q1",
          content: {
            kind: "single_choice",
            stem: "Pick one",
            options: [{ id: "opt-a", label: "A", text: "One" }],
          },
          source_ref: null,
          media_segment_id: null,
        },
        {
          id: ITEM_2,
          exercise_id: EX_ID,
          part_id: PART_ID,
          stable_key: "q2",
          position: 2,
          item_kind: "question",
          prompt: "Q2",
          content: { kind: "text_gap", stem: "Type one word" },
          source_ref: null,
          media_segment_id: null,
        },
        {
          id: ITEM_3,
          exercise_id: EX_ID,
          part_id: PART_ID,
          stable_key: "q3",
          position: 3,
          item_kind: "self_check",
          prompt: "Q3",
          content: { kind: "open_response", prompt: "Explain" },
          source_ref: null,
          media_segment_id: null,
        },
      ],
      exercise_media_links: [
        {
          id: "link-1",
          exercise_id: EX_ID,
          part_id: PART_ID,
          exercise_item_id: null,
          media_asset_id: ASSET_READY,
          role: "part_audio",
          slot_key: "main",
          alt_text: null,
        },
      ],
      answer_keys: [
        {
          exercise_item_id: ITEM_1,
          answer: { correctOptionId: "opt-a", explanation: "A fits" },
          scoring_config: { mode: "exact_option" },
        },
        {
          exercise_item_id: ITEM_2,
          answer: { acceptedAnswers: ["who", "that"] },
          scoring_config: { mode: "normalized_text" },
        },
        {
          exercise_item_id: ITEM_3,
          answer: { modelAnswers: ["Sample answer"], rubric: "Mention reason" },
          scoring_config: { mode: "self_check" },
        },
      ],
      media_segments: [],
      media_assets: [{ id: ASSET_READY, upload_state: "ready", object_key: "courses/b1/LISTENING/draft-dict/audio/a.mp3", duration_ms: 4000 }],
    });
    getSupabaseAdminClientMock.mockReturnValue(db);
    presignDownloadUrlMock.mockResolvedValue({
      url: "https://r2.example.test/part.mp3",
      expiresAt: "2026-11-29T01:00:00Z",
    });

    const preview = await loadStaffExercisePreview(EX_ID);

    expect(preview.parts[0].audio?.url).toBe("https://r2.example.test/part.mp3");
    expect(preview.items.map((i) => i.answerKey)).toEqual([
      { mode: "exact_option", summary: "Correct option: opt-a", explanation: "A fits", rubric: null },
      { mode: "normalized_text", summary: "Accepted answers: who | that", explanation: null, rubric: null },
      { mode: "self_check", summary: "Model answers: Sample answer", explanation: null, rubric: "Mention reason" },
    ]);
    expect(writes).toEqual([]);
  });
});
