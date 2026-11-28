import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const COURSE_ID = "00000000-0000-4000-8000-000000000001";
const EX = "11111111-1111-4111-8111-111111111111";
const A = "22222222-2222-4222-8222-222222222222";
const B = "33333333-3333-4333-8333-333333333333";
const FOREIGN = "44444444-4444-4444-8444-444444444444";
const auth = vi.fn();
const admin = vi.fn(() => client("admin"));
let tables: Record<string, Row[]>;
let writes: { table: string; operation: string; value: unknown }[];
let reads: string[];
let failure: string | null;
let replay: Row | null;
vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: async () => client("session") }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: admin }));
function client(kind: string) {
  return { rpc(name: string, value: Row) {
    if (name === "get_dictation_submission") return Promise.resolve({ data: replay, error: null });
    writes.push({ table: name, operation: "rpc", value });
    return Promise.resolve(failure === "rpc" ? { data: null, error: new Error("db failure") } : { data: value.p_result, error: null });
  }, from(table: string) {
    let rows = [...(tables[table] ?? [])];
    let operation = "read";
    const builder = {
      select() { if (operation === "read") reads.push(`${kind}:${table}`); return this; },
      eq(key: string, value: unknown) { rows = rows.filter(r => r[key] === value); return this; },
      in(key: string, values: unknown[]) { rows = rows.filter(r => values.includes(r[key])); return this; },
      order(key: string) { rows.sort((a,b) => Number(a[key])-Number(b[key])); return this; },
      insert(value: unknown) { operation = `insert:${table}`; writes.push({table, operation: "insert", value}); return this; },
      update(value: unknown) { operation = `update:${table}`; writes.push({table, operation: "update", value}); return this; },
      single() { return Promise.resolve(result()); },
      maybeSingle() { return Promise.resolve(result()); },
      then(resolve: (value: unknown) => unknown) { return Promise.resolve(result(true)).then(resolve); },
    };
    function result(many = false) {
      if (failure === operation || failure === `${kind}:${table}`) return { data: null, error: new Error("db failure") };
      if (operation === "insert:attempts" || operation === "update:attempts") return { data: { id: "attempt" }, error: null };
      return { data: many ? rows : rows[0] ?? null, error: null };
    }
    return builder;
  } };
}
const { submitDictation } = await import("@/features/exercises/dictation/actions");
const submission = () => ({
  exerciseId: EX,
  answers: [
    { exerciseItemId: A, response: "one two" },
    { exerciseItemId: B, response: "one two" },
  ],
});
beforeEach(() => {
  vi.clearAllMocks(); auth.mockResolvedValue({ id: "session-user" }); writes = []; reads = []; failure = null; replay = null;
  tables = {
    exercises: [{ id: EX, course_id: COURSE_ID, exercise_type: "dictation", is_published: true }],
    enrollments: [{ id: "enr-1", user_id: "session-user", course_id: COURSE_ID, status: "active" }],
    exercise_items: [{ id: B, exercise_id: EX, position: 2 }, { id: A, exercise_id: EX, position: 1 }],
    answer_keys: [A, B].map(id => ({ exercise_item_id: id, answer: { transcript: "one two" }, scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true } })),
  };
});
describe("submitDictation", () => {
  it("propagates auth redirects before reads", async () => { auth.mockRejectedValue(new Error("REDIRECT")); await expect(submitDictation(submission())).rejects.toThrow("REDIRECT"); expect(reads).toEqual([]); });
  it("refuses foreign ids before service reads", async () => { const input = submission(); input.answers.push({exerciseItemId: FOREIGN, response: "x"}); expect((await submitDictation(input)).ok).toBe(false); expect(reads).not.toContain("admin:answer_keys"); expect(writes).toEqual([]); });
  it("grades all items in position order and persists only server grades and owner", async () => {
    const input = {
      exerciseId: EX,
      answers: [
        { exerciseItemId: A, response: "one two" },
        { exerciseItemId: B, response: "one" },
      ],
      user_id: "attacker",
      score: 999,
    };
    const result = await submitDictation(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.score).toBe(0.75); expect(result.maxScore).toBe(1);
    expect(result.items.map(i => [i.exerciseItemId,i.score,i.canonicalTranscript])).toEqual([[A,1,"one two"],[B,0.5,"one two"]]);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ operation: "rpc", table: "save_dictation_submission", value: {
      p_user_id: "session-user", p_exercise_id: EX, p_result: { score: 0.75, maxScore: 1 },
      p_answers: [
        { exercise_item_id: A, response: {text: "one two"}, score: 1, is_correct: true, feedback: result.items[0].diff },
        { exercise_item_id: B, response: {text: "one"}, score: 0.5, is_correct: false, feedback: result.items[1].diff },
      ],
    } });
  });
  it("rejects missing or whitespace-only dictation items without revealing transcripts", async () => {
    const input = submission();
    input.answers[0].response = "   ";
    const blankRes = await submitDictation(input);
    expect(blankRes.ok).toBe(false);
    expect(JSON.stringify(blankRes)).not.toContain("one two");
    expect(writes).toEqual([]);

    const partialRes = await submitDictation({ exerciseId: EX, answers: [{ exerciseItemId: A, response: "one two" }] });
    expect(partialRes.ok).toBe(false);
    expect(reads).not.toContain("admin:answer_keys");
    expect(writes).toEqual([]);
  });
  it("requires active course enrollment before reading answer keys", async () => {
    tables.enrollments = [];
    const result = await submitDictation(submission());
    expect(result.ok).toBe(false);
    expect(reads).not.toContain("admin:answer_keys");
    expect(writes).toEqual([]);
  });
  it("rejects inaccessible or mismatched assignments before reading answer keys", async () => {
    const request = { ...submission(), assignmentId: FOREIGN };
    tables.classroom_assignments = [];
    expect((await submitDictation(request)).ok).toBe(false);
    expect(reads).not.toContain("admin:answer_keys");
    tables.classroom_assignments = [{ id: FOREIGN, exercise_id: B }];
    expect((await submitDictation(request)).ok).toBe(false);
    expect(reads).not.toContain("admin:answer_keys");
  });
  it("returns the saved receipt rather than a newly computed grade on replay", async () => {
    const saved = { ok: true, attemptId: A, score: 0.25, maxScore: 1, items: [] };
    replay = saved;
    tables.exercises = [];
    expect(await submitDictation({ ...submission(), submissionId: A })).toEqual(saved);
    expect(reads).not.toContain("admin:answer_keys");
  });
  it.each(["duplicate", "too long", "too many", "bad id"])("rejects %s input", async reason => { const input = submission(); if(reason === "duplicate") input.answers.push(input.answers[0]); if(reason === "too long") input.answers[0].response = "x".repeat(5001); if(reason === "too many") input.answers = Array(201).fill(input.answers[0]); if(reason === "bad id") input.exerciseId = "bad"; expect((await submitDictation(input)).ok).toBe(false); expect(writes).toEqual([]); });
  it.each(["invisible", "unpublished", "wrong type", "no items", "missing key", "invalid key", "invalid config"])("refuses %s", async reason => { if(reason === "invisible") tables.exercises = []; if(reason === "unpublished") tables.exercises[0].is_published = false; if(reason === "wrong type") tables.exercises[0].exercise_type = "other"; if(reason === "no items") tables.exercise_items = []; if(reason === "missing key") tables.answer_keys.pop(); if(reason === "invalid key") tables.answer_keys[0].answer = {}; if(reason === "invalid config") tables.answer_keys[0].scoring_config = {}; expect((await submitDictation(submission())).ok).toBe(false); expect(writes).toEqual([]); });
  it.each(["rpc"])("does not return transcripts on %s failure", async stage => { failure = stage; const result = await submitDictation(submission()); expect(result.ok).toBe(false); expect(JSON.stringify(result)).not.toContain("one two"); });
  it.each(["session:exercises", "session:exercise_items", "admin:answer_keys"])("refuses read failure at %s without writes", async stage => { failure = stage; const result = await submitDictation(submission()); expect(result.ok).toBe(false); expect(writes).toEqual([]); expect(JSON.stringify(result)).not.toContain("one two"); });
  it("preserves full precision when averaging item grades", async () => {
    tables.answer_keys[0].answer = { transcript: "one two three" };
    const result = await submitDictation(submission());
    expect(result.ok && result.score).toBe((2 / 3 + 1) / 2);
    expect(writes[0].value).toMatchObject({ p_result: { score: (2 / 3 + 1) / 2 } });
  });
  it("logs save failures without responses or transcripts", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    failure = "rpc";
    await submitDictation(submission());
    const message = String(log.mock.calls[0][0]);
    expect(message).toContain("dictation_submission_failed");
    expect(message).not.toContain("one two");
    log.mockRestore();
  });
  it("rejects keys normalizing to no words before writing", async () => { tables.answer_keys[0].answer = { transcript: "!!!" }; expect((await submitDictation(submission())).ok).toBe(false); expect(writes).toEqual([]); });
  it("limits pathological quadratic work before writes", async () => { tables.answer_keys[0].answer = { transcript: Array(1001).fill("a").join(" ") }; const input = submission(); input.answers[0].response = Array(1001).fill("a").join(" "); expect((await submitDictation(input)).ok).toBe(false); expect(writes).toEqual([]); });
  it("asks for a shorter response when student input exceeds the grading limit", async () => { tables.answer_keys[0].answer = { transcript: Array(1001).fill("a").join(" ") }; const input = submission(); input.answers[0].response = Array(1001).fill("a").join(" "); const result = await submitDictation(input); expect(result).toEqual({ ok: false, error: expect.stringMatching(/shorter/i) }); expect(writes).toEqual([]); });
  it("preserves raw whitespace, punctuation and case in the persisted response", async () => { const input = submission(); input.answers[0].response = "  ONE,\n  Two!  "; const result = await submitDictation(input); expect(result.ok).toBe(true); expect(writes[0].value).toMatchObject({ p_answers: expect.arrayContaining([expect.objectContaining({ response: { text: input.answers[0].response }, score: 1 })]) }); });
});
