import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPublicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";

/**
 * R6 First Completion & Answer Release Integration Tests.
 *
 * Verifies DB grants, RLS policies, RPC validation, and completion tracking
 * across dictation, multipart grammar_bank, grammar_lesson, timed reading_test,
 * and content_revision bumps.
 */

const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const password = "r6-integration-password-1";

let db: SupabaseClient<Database>;
let studentClient: SupabaseClient<Database>;
let studentId = "";
let teacherId = "";
let courseId = "";
let skillListening = "";
let skillGrammar = "";
let skillReading = "";
let skillVocabulary = "";
const createdSkills: string[] = [];

let dictationExId = "";
let dictItems: string[] = [];

let bankExId = "";
let bankParts: string[] = [];
let bankItems: string[] = [];

let lessonExId = "";
let lessonItemId = "";

let readingExId = "";
let readingItems: string[] = [];

let vocabExId = "";
let vocabItems: string[] = [];

async function ensureSkill(code: string, name: string): Promise<string> {
  const existing = await db.from("skills").select("id").eq("code", code).maybeSingle();
  if (existing.data) return existing.data.id;
  const ins = await db.from("skills").insert({ code, name }).select("id").single();
  if (ins.error) throw ins.error;
  createdSkills.push(ins.data.id);
  return ins.data.id;
}

beforeAll(async () => {
  if (!RUN) return;
  db = getSupabaseAdminClient();
  const env = getPublicEnv();

  const tEmail = `r6-t-${stamp}@example.com`;
  const sEmail = `r6-s-${stamp}@example.com`;
  const [tRes, sRes] = await Promise.all([
    db.auth.admin.createUser({ email: tEmail, password, email_confirm: true }),
    db.auth.admin.createUser({ email: sEmail, password, email_confirm: true }),
  ]);
  if (tRes.error || sRes.error || !tRes.data.user || !sRes.data.user) {
    throw tRes.error ?? sRes.error ?? new Error("Failed to create fixture users");
  }
  teacherId = tRes.data.user.id;
  studentId = sRes.data.user.id;
  await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

  studentClient = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const login = await studentClient.auth.signInWithPassword({ email: sEmail, password });
  if (login.error) throw login.error;

  const courseRes = await db
    .from("courses")
    .insert({ slug: `r6-course-${stamp}`, name: "R6 Course", is_published: true })
    .select("id")
    .single();
  if (courseRes.error) throw courseRes.error;
  courseId = courseRes.data.id;

  skillListening = await ensureSkill("LISTENING", "Listening");
  skillGrammar = await ensureSkill("GRAMMAR", "Grammar");
  skillReading = await ensureSkill("READING", "Reading");
  skillVocabulary = await ensureSkill("VOCABULARY", "Vocabulary");

  await db.from("course_skills").insert([
    { course_id: courseId, skill_id: skillListening },
    { course_id: courseId, skill_id: skillGrammar },
    { course_id: courseId, skill_id: skillReading },
    { course_id: courseId, skill_id: skillVocabulary },
  ]);
  await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
  await db.from("enrollments").insert({ user_id: studentId, course_id: courseId, status: "active" });

  // 1. Dictation (2 items)
  const dictRes = await db
    .from("exercises")
    .insert({
      course_id: courseId,
      skill_id: skillListening,
      slug: `r6-dict-${stamp}`,
      title: "R6 Dictation",
      exercise_type: "dictation",
      permission_status: "owned",
      source_provider: "original",
      created_by: teacherId,
      is_published: false,
    })
    .select("id")
    .single();
  if (dictRes.error) throw dictRes.error;
  dictationExId = dictRes.data.id;
  const dItemsRes = await db
    .from("exercise_items")
    .insert([
      { exercise_id: dictationExId, position: 1, content: {} },
      { exercise_id: dictationExId, position: 2, content: {} },
    ])
    .select("id, position")
    .order("position");
  if (dItemsRes.error) throw dItemsRes.error;
  dictItems = dItemsRes.data.map((i) => i.id);
  await db.from("answer_keys").insert(
    dictItems.map((id) => ({
      exercise_item_id: id,
      answer: { transcript: "secret words" },
      scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true },
    })),
  );
  await db.from("exercises").update({ is_published: true }).eq("id", dictationExId);

  // 2. Multipart grammar_bank (2 parts, 1 item each)
  const bankRes = await db
    .from("exercises")
    .insert({
      course_id: courseId,
      skill_id: skillGrammar,
      slug: `r6-bank-${stamp}`,
      title: "R6 Grammar Bank",
      exercise_type: "grammar_bank",
      permission_status: "owned",
      source_provider: "original",
      created_by: teacherId,
      is_published: false,
    })
    .select("id")
    .single();
  if (bankRes.error) throw bankRes.error;
  bankExId = bankRes.data.id;
  const bPartsRes = await db
    .from("exercise_parts")
    .insert([
      { exercise_id: bankExId, part_key: "sec-1", position: 1, title: "Section 1", stimulus: { kind: "none" } },
      { exercise_id: bankExId, part_key: "sec-2", position: 2, title: "Section 2", stimulus: { kind: "none" } },
    ])
    .select("id, position")
    .order("position");
  if (bPartsRes.error) throw bPartsRes.error;
  bankParts = bPartsRes.data.map((p) => p.id);
  const bItemsRes = await db
    .from("exercise_items")
    .insert([
      {
        exercise_id: bankExId,
        part_id: bankParts[0],
        stable_key: "b-q1",
        position: 1,
        item_kind: "question",
        content: { kind: "single_choice", stem: "Q1", options: [{ id: "a", label: "A", text: "Yes" }, { id: "b", label: "B", text: "No" }] },
      },
      {
        exercise_id: bankExId,
        part_id: bankParts[1],
        stable_key: "b-q2",
        position: 2,
        item_kind: "question",
        content: { kind: "single_choice", stem: "Q2", options: [{ id: "a", label: "A", text: "Yes" }, { id: "b", label: "B", text: "No" }] },
      },
    ])
    .select("id, position")
    .order("position");
  if (bItemsRes.error) throw bItemsRes.error;
  bankItems = bItemsRes.data.map((i) => i.id);
  await db.from("answer_keys").insert(
    bankItems.map((id) => ({
      exercise_item_id: id,
      answer: { correctOptionId: "a", explanation: "Option A is right" },
      scoring_config: { mode: "exact_option" },
    })),
  );
  await db.from("exercises").update({ is_published: true }).eq("id", bankExId);

  // 3. Single-part grammar_lesson (1 theory_block + 1 checkpoint question)
  const lessonRes = await db
    .from("exercises")
    .insert({
      course_id: courseId,
      skill_id: skillGrammar,
      slug: `r6-lesson-${stamp}`,
      title: "R6 Grammar Lesson",
      exercise_type: "grammar_lesson",
      permission_status: "owned",
      source_provider: "original",
      created_by: teacherId,
      is_published: false,
    })
    .select("id")
    .single();
  if (lessonRes.error) throw lessonRes.error;
  lessonExId = lessonRes.data.id;
  const lPart = await db
    .from("exercise_parts")
    .insert({ exercise_id: lessonExId, part_key: "p1", position: 1, title: "Lesson", stimulus: { kind: "theory" } })
    .select("id")
    .single();
  if (lPart.error) throw lPart.error;
  const lItems = await db
    .from("exercise_items")
    .insert([
      {
        exercise_id: lessonExId,
        part_id: lPart.data.id,
        stable_key: "theory-1",
        position: 1,
        item_kind: "theory_block",
        content: { kind: "theory_block", heading: "Past simple", body: "Add -ed." },
      },
      {
        exercise_id: lessonExId,
        part_id: lPart.data.id,
        stable_key: "check-1",
        position: 2,
        item_kind: "question",
        content: { kind: "single_choice", stem: "Check 1", options: [{ id: "a", label: "A", text: "Walked" }, { id: "b", label: "B", text: "Walk" }] },
      },
    ])
    .select("id, stable_key");
  if (lItems.error) throw lItems.error;
  lessonItemId = lItems.data.find((i) => i.stable_key === "check-1")!.id;
  await db.from("answer_keys").insert({
    exercise_item_id: lessonItemId,
    answer: { correctOptionId: "a", explanation: "Past simple is walked" },
    scoring_config: { mode: "exact_option" },
  });
  await db.from("exercises").update({ is_published: true }).eq("id", lessonExId);

  // 4. Timed reading_test (2 items)
  const readRes = await db
    .from("exercises")
    .insert({
      course_id: courseId,
      skill_id: skillReading,
      slug: `r6-read-${stamp}`,
      title: "R6 Timed Reading",
      exercise_type: "reading_test",
      permission_status: "owned",
      source_provider: "original",
      created_by: teacherId,
      is_published: false,
      settings: { durationMinutes: 10 },
    })
    .select("id")
    .single();
  if (readRes.error) throw readRes.error;
  readingExId = readRes.data.id;
  const rPart = await db
    .from("exercise_parts")
    .insert({ exercise_id: readingExId, part_key: "p1", position: 1, title: "Part 1", stimulus: { kind: "none" } })
    .select("id")
    .single();
  if (rPart.error) throw rPart.error;
  const rItems = await db
    .from("exercise_items")
    .insert([
      {
        exercise_id: readingExId,
        part_id: rPart.data.id,
        stable_key: "r-q1",
        position: 1,
        item_kind: "question",
        content: { kind: "single_choice", stem: "R1", options: [{ id: "a", label: "A", text: "One" }, { id: "b", label: "B", text: "Two" }] },
      },
      {
        exercise_id: readingExId,
        part_id: rPart.data.id,
        stable_key: "r-q2",
        position: 2,
        item_kind: "question",
        content: { kind: "single_choice", stem: "R2", options: [{ id: "a", label: "A", text: "One" }, { id: "b", label: "B", text: "Two" }] },
      },
    ])
    .select("id, position")
    .order("position");
  if (rItems.error) throw rItems.error;
  readingItems = rItems.data.map((i) => i.id);
  await db.from("answer_keys").insert(
    readingItems.map((id) => ({
      exercise_item_id: id,
      answer: { correctOptionId: "a", explanation: "A is in text" },
      scoring_config: { mode: "exact_option" },
    })),
  );
  await db.from("exercises").update({ is_published: true }).eq("id", readingExId);

  // 5. Scored vocab_deck (3 study_card items)
  const vocabRes = await db
    .from("exercises")
    .insert({
      course_id: courseId,
      skill_id: skillVocabulary,
      slug: `r6-vocab-${stamp}`,
      title: "R6 Vocab Deck",
      exercise_type: "vocab_deck",
      permission_status: "owned",
      source_provider: "original",
      created_by: teacherId,
      is_published: false,
    })
    .select("id")
    .single();
  if (vocabRes.error) throw vocabRes.error;
  vocabExId = vocabRes.data.id;
  const vPart = await db
    .from("exercise_parts")
    .insert({ exercise_id: vocabExId, part_key: "deck", position: 1, title: "Deck", stimulus: { kind: "none" } })
    .select("id")
    .single();
  if (vPart.error) throw vPart.error;
  const vItems = await db
    .from("exercise_items")
    .insert([
      {
        exercise_id: vocabExId,
        part_id: vPart.data.id,
        stable_key: "v-1",
        position: 1,
        item_kind: "study_card",
        content: { kind: "study_card", headword: "apple", meaningVi: "táo" },
      },
      {
        exercise_id: vocabExId,
        part_id: vPart.data.id,
        stable_key: "v-2",
        position: 2,
        item_kind: "study_card",
        content: { kind: "study_card", headword: "book", meaningVi: "sách" },
      },
      {
        exercise_id: vocabExId,
        part_id: vPart.data.id,
        stable_key: "v-3",
        position: 3,
        item_kind: "study_card",
        content: { kind: "study_card", headword: "cat", meaningVi: "mèo" },
      },
    ])
    .select("id, position")
    .order("position");
  if (vItems.error) throw vItems.error;
  vocabItems = vItems.data.map((i) => i.id);
  await db.from("exercises").update({ is_published: true }).eq("id", vocabExId);
}, 60_000);

afterAll(async () => {
  if (!RUN || !db) return;
  if (studentId) await db.from("attempts").delete().eq("user_id", studentId);
  for (const exId of [dictationExId, bankExId, lessonExId, readingExId, vocabExId].filter(Boolean)) {
    await db.from("exercises").delete().eq("id", exId);
  }
  if (courseId) await db.from("courses").delete().eq("id", courseId);
  for (const sId of createdSkills) await db.from("skills").delete().eq("id", sId);
  for (const uid of [studentId, teacherId].filter(Boolean)) await db.auth.admin.deleteUser(uid);
}, 60_000);

describe.skipIf(!RUN)("R6 first completion & answer release", () => {
  it("blocks authenticated students from reading attempt_answers.feedback directly", async () => {
    const res = await studentClient.from("attempt_answers").select("feedback").limit(1);
    expect(res.error?.code).toBe("42501");
    expect(res.data).toBeNull();
  });

  it("requires non-whitespace responses on all dictation items before unlocking review", async () => {
    const dictRev = (await db.from("exercises").select("content_revision").eq("id", dictationExId).single()).data!.content_revision;
    const expectedDict = dictItems.map((id) => ({
      id,
      answer: { transcript: "secret words" },
      config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true },
    }));

    const subId1 = randomUUID();
    const partialAttempt = await db.rpc("save_dictation_submission", {
      p_submission_id: subId1,
      p_user_id: studentId,
      p_exercise_id: dictationExId,
      p_assignment_id: null as unknown as string,
      p_request: [] as Json,
      p_result: { ok: true, attemptId: subId1, score: 0.5, maxScore: 1, items: [] } as Json,
      p_answers: [
        { exercise_item_id: dictItems[0], response: { text: "secret words" }, score: 1, is_correct: true, feedback: [] },
        { exercise_item_id: dictItems[1], response: { text: "   " }, score: 0, is_correct: false, feedback: [] },
      ] as Json,
      p_expected: expectedDict as Json,
    });
    expect(partialAttempt.error).not.toBeNull();

    const subId2 = randomUUID();
    const okAttempt = await db.rpc("save_dictation_submission", {
      p_submission_id: subId2,
      p_user_id: studentId,
      p_exercise_id: dictationExId,
      p_assignment_id: null as unknown as string,
      p_request: { items: ["secret words", "wrong"] } as Json,
      p_result: { ok: true, attemptId: subId2, score: 0.5, maxScore: 1, items: [] } as Json,
      p_answers: [
        { exercise_item_id: dictItems[0], response: { text: "secret words" }, score: 1, is_correct: true, feedback: [{ kind: "match" }] },
        { exercise_item_id: dictItems[1], response: { text: "wrong" }, score: 0, is_correct: false, feedback: [{ kind: "diff" }] },
      ] as Json,
      p_expected: expectedDict as Json,
    });
    expect(okAttempt.error).toBeNull();

    const reviews = await studentClient.from("attempt_item_reviews").select("exercise_item_id, feedback").eq("attempt_id", subId2);
    expect(reviews.error).toBeNull();
    expect(reviews.data).toHaveLength(2);

    const completions = await studentClient.from("exercise_completions").select("exercise_version").eq("exercise_id", dictationExId);
    expect(completions.data).toEqual([{ exercise_version: dictRev }]);
  });

  it("withholds multipart grammar_bank review until every distinct section is saved, even with a zero score", async () => {
    const p1Save = await db.rpc("save_structured_section_progress", {
      p_user_id: studentId,
      p_exercise_id: bankExId,
      p_assignment_id: null as unknown as string,
      p_part_id: bankParts[0],
      p_answers: [{ exerciseItemId: bankItems[0], response: { optionId: "b" } }] as Json,
    });
    expect(p1Save.error).toBeNull();
    const progress1 = p1Save.data as { attemptId: string; allSectionsSaved: boolean };
    expect(progress1.allSectionsSaved).toBe(false);

    // Repeating Section 1 does not satisfy Section 2 or unlock reviews.
    const p1Repeat = await db.rpc("save_structured_section_progress", {
      p_user_id: studentId,
      p_exercise_id: bankExId,
      p_assignment_id: null as unknown as string,
      p_part_id: bankParts[0],
      p_answers: [{ exerciseItemId: bankItems[0], response: { optionId: "b" } }] as Json,
    });
    expect((p1Repeat.data as { allSectionsSaved: boolean }).allSectionsSaved).toBe(false);
    expect((await studentClient.from("attempt_item_reviews").select("exercise_item_id").eq("attempt_id", progress1.attemptId)).data).toEqual([]);

    const expectedSnapshot = bankItems.map((id) => ({
      id,
      kind: "question",
      answer: { correctOptionId: "a", explanation: "Option A is right" },
      config: { mode: "exact_option" },
    }));

    // Premature finalization fails.
    const earlyCommit = await db.rpc("commit_structured_attempt_finalization", {
      p_attempt_id: progress1.attemptId,
      p_user_id: studentId,
      p_expected: expectedSnapshot as Json,
      p_answers: [] as Json,
      p_score: 0,
      p_max_score: 2,
      p_result: {} as Json,
    });
    expect(earlyCommit.error).not.toBeNull();

    // Save Section 2 (also wrong -> score 0/2), then finalize -> review unlocks even on 0 score!
    const p2Save = await db.rpc("save_structured_section_progress", {
      p_user_id: studentId,
      p_exercise_id: bankExId,
      p_assignment_id: null as unknown as string,
      p_part_id: bankParts[1],
      p_answers: [{ exerciseItemId: bankItems[1], response: { optionId: "b" } }] as Json,
    });
    expect((p2Save.data as { allSectionsSaved: boolean }).allSectionsSaved).toBe(true);

    const finalize = await db.rpc("commit_structured_attempt_finalization", {
      p_attempt_id: progress1.attemptId,
      p_user_id: studentId,
      p_expected: expectedSnapshot as Json,
      p_answers: bankItems.map((id) => ({
        exercise_item_id: id,
        response: { optionId: "b" },
        score: 0,
        is_correct: false,
        feedback: { mode: "exact_option", selectedOptionId: "b", correctOptionId: "a" },
      })) as Json,
      p_score: 0,
      p_max_score: 2,
      p_result: { ok: true, attemptId: progress1.attemptId, score: 0, maxScore: 2, items: [] } as Json,
    });
    expect(finalize.error).toBeNull();

    const reviews = await studentClient.from("attempt_item_reviews").select("exercise_item_id").eq("attempt_id", progress1.attemptId);
    expect(reviews.data).toHaveLength(2);
  });

  it("keeps study_completions separate from grammar_lesson completion and isolates exercise_version across edits", async () => {
    await studentClient.from("study_completions").insert({
      user_id: studentId,
      exercise_id: lessonExId,
      mode: "study",
    });
    expect((await studentClient.from("exercise_completions").select("id").eq("exercise_id", lessonExId)).data).toEqual([]);

    const subId = randomUUID();
    const expectedSnapshot = [
      { id: (await db.from("exercise_items").select("id").eq("exercise_id", lessonExId).eq("stable_key", "theory-1").single()).data!.id, kind: "theory_block", answer: null, config: null },
      { id: lessonItemId, kind: "question", answer: { correctOptionId: "a", explanation: "Past simple is walked" }, config: { mode: "exact_option" } },
    ].sort((a, b) => a.id.localeCompare(b.id));
    // Match DB ordering by position, id (theory-1 is pos 1, check-1 is pos 2)
    const itemsOrdered = await db.from("exercise_items").select("id, item_kind").eq("exercise_id", lessonExId).order("position").order("id");
    const keysRes = await db.from("answer_keys").select("exercise_item_id, answer, scoring_config").eq("exercise_item_id", lessonItemId);
    const snapshot = (itemsOrdered.data ?? []).map((it) => {
      const k = (keysRes.data ?? []).find((x) => x.exercise_item_id === it.id);
      return { id: it.id, kind: it.item_kind, answer: k?.answer ?? null, config: k?.scoring_config ?? null };
    });
    void expectedSnapshot;

    const lessonRev = (await db.from("exercises").select("content_revision").eq("id", lessonExId).single()).data!.content_revision;
    const saved = await db.rpc("save_exercise_submission", {
      p_submission_id: subId,
      p_user_id: studentId,
      p_exercise_id: lessonExId,
      p_assignment_id: null as unknown as string,
      p_request: [{ exerciseItemId: lessonItemId, optionId: "a" }] as Json,
      p_result: { ok: true, attemptId: subId, score: 1, maxScore: 1, items: [] } as Json,
      p_answers: [{
        exercise_item_id: lessonItemId,
        response: { optionId: "a" },
        score: 1,
        is_correct: true,
        feedback: { mode: "exact_option", selectedOptionId: "a", correctOptionId: "a" },
      }] as Json,
      p_expected: snapshot as Json,
      p_score: 1,
      p_max_score: 1,
      p_metadata: {} as Json,
      p_finalization_reason: "manual",
    });
    expect(saved.error).toBeNull();
    expect((await studentClient.from("exercise_completions").select("exercise_version").eq("exercise_id", lessonExId)).data).toEqual([{ exercise_version: lessonRev }]);

    // Draft edit bumps content_revision further.
    await db.from("exercises").update({ is_published: false }).eq("id", lessonExId);
    await db.from("exercise_items").update({ prompt: "Updated check" }).eq("id", lessonItemId);
    await db.from("exercises").update({ is_published: true }).eq("id", lessonExId);

    const exRev = await db.from("exercises").select("content_revision").eq("id", lessonExId).single();
    expect(exRev.data?.content_revision).toBeGreaterThan(lessonRev);

    // v1 review stays readable, while v2 has no completion yet.
    expect((await studentClient.from("attempt_item_reviews").select("exercise_item_id").eq("attempt_id", subId)).data).toHaveLength(1);
    expect((await studentClient.from("exercise_completions").select("exercise_version").eq("exercise_id", lessonExId).eq("exercise_version", exRev.data!.content_revision)).data).toEqual([]);
  });

  it("keeps timed test reviews locked while active and unlocks on expiry finalization", async () => {
    const readingRev = (await db.from("exercises").select("content_revision").eq("id", readingExId).single()).data!.content_revision;
    const startRes = await db.rpc("start_timed_attempt", {
      p_user_id: studentId,
      p_exercise_id: readingExId,
      p_assignment_id: null as unknown as string,
      p_duration_minutes: 5,
    });
    expect(startRes.error).toBeNull();
    const attemptId = (startRes.data as { attemptId: string }).attemptId;

    const saveRes = await db.rpc("save_timed_attempt_answers", {
      p_attempt_id: attemptId,
      p_user_id: studentId,
      p_answers: [{ exerciseItemId: readingItems[0], response: { optionId: "a" } }] as Json,
    });
    expect(saveRes.error).toBeNull();
    const savedAt = (saveRes.data as { savedAt: string }).savedAt;
    expect((await studentClient.from("attempt_item_reviews").select("exercise_item_id").eq("attempt_id", attemptId)).data).toEqual([]);

    const itemsOrdered = await db.from("exercise_items").select("id, item_kind").eq("exercise_id", readingExId).order("position").order("id");
    const keysRes = await db.from("answer_keys").select("exercise_item_id, answer, scoring_config").in("exercise_item_id", readingItems);
    const snapshot = (itemsOrdered.data ?? []).map((it) => {
      const k = (keysRes.data ?? []).find((x) => x.exercise_item_id === it.id);
      return { id: it.id, kind: it.item_kind, answer: k?.answer ?? null, config: k?.scoring_config ?? null };
    });

    const finRes = await db.rpc("commit_timed_attempt_finalization", {
      p_attempt_id: attemptId,
      p_user_id: studentId,
      p_answers: [{
        exercise_item_id: readingItems[0],
        response: { optionId: "a" },
        score: 1,
        is_correct: true,
        feedback: { mode: "exact_option", selectedOptionId: "a", correctOptionId: "a" },
      }] as Json,
      p_expected: snapshot as Json,
      p_score: 1,
      p_max_score: 2,
      p_finalization_reason: "expired",
      p_expected_latest_save: savedAt,
      p_result: { ok: true, attemptId, score: 1, maxScore: 2, items: [] } as Json,
    });
    expect(finRes.error).toBeNull();
    expect((await studentClient.from("attempt_item_reviews").select("exercise_item_id").eq("attempt_id", attemptId)).data).toHaveLength(1);
    expect((await studentClient.from("exercise_completions").select("exercise_version").eq("exercise_id", readingExId)).data).toEqual([{ exercise_version: readingRev }]);
  });

  it("commits scored vocab rounds atomically via commit_vocab_game_submission and preserves first_attempt_id", async () => {
    const vocabRev = (await db.from("exercises").select("content_revision").eq("id", vocabExId).single()).data!.content_revision;

    const createRound = async (promptIds: string[]) => {
      const att = await db
        .from("attempts")
        .insert({
          user_id: studentId,
          exercise_id: vocabExId,
          course_id: courseId,
          exercise_version: vocabRev,
          is_completed: false,
          review_unlocked: false,
          metadata: { runner: "vocab_game", gameMode: "type_word" },
        })
        .select("id")
        .single();
      if (att.error) throw att.error;
      const sess = await db.from("vocab_game_sessions").insert({
        attempt_id: att.data.id,
        user_id: studentId,
        exercise_id: vocabExId,
        game_mode: "type_word",
        prompt_item_ids: promptIds,
        option_mappings: {},
      });
      if (sess.error) throw sess.error;
      return att.data.id;
    };

    const attempt1Id = await createRound(vocabItems);
    const partialCommit = await db.rpc("commit_vocab_game_submission", {
      p_attempt_id: attempt1Id,
      p_user_id: studentId,
      p_request: { gameMode: "type_word" } as Json,
      p_result: { ok: true, attemptId: attempt1Id, score: 1, maxScore: 3, items: [] } as Json,
      p_answers: [
        {
          exercise_item_id: vocabItems[0],
          response: { text: "apple" },
          score: 1,
          is_correct: true,
          feedback: { mode: "normalized_text" },
        },
      ] as Json,
      p_score: 1,
      p_max_score: 3,
    });
    expect(partialCommit.error).not.toBeNull();
    expect((await studentClient.from("attempt_item_reviews").select("exercise_item_id").eq("attempt_id", attempt1Id)).data).toEqual([]);

    const fullAnswers = vocabItems.map((id) => ({
      exercise_item_id: id,
      response: { text: "answer" },
      score: 1,
      is_correct: true,
      feedback: { mode: "normalized_text", acceptedAnswers: ["answer"] },
    }));
    const receipt1 = { ok: true, attemptId: attempt1Id, score: 3, maxScore: 3, items: [] };

    const commit1 = await db.rpc("commit_vocab_game_submission", {
      p_attempt_id: attempt1Id,
      p_user_id: studentId,
      p_request: { gameMode: "type_word" } as Json,
      p_result: receipt1 as Json,
      p_answers: fullAnswers as Json,
      p_score: 3,
      p_max_score: 3,
    });
    expect(commit1.error).toBeNull();
    expect(commit1.data).toEqual(receipt1);

    // Replay returns saved receipt idempotently
    const replay1 = await db.rpc("commit_vocab_game_submission", {
      p_attempt_id: attempt1Id,
      p_user_id: studentId,
      p_request: { gameMode: "type_word" } as Json,
      p_result: { ok: true, attemptId: attempt1Id, score: 0, maxScore: 3, items: [] } as Json,
      p_answers: fullAnswers as Json,
      p_score: 0,
      p_max_score: 3,
    });
    expect(replay1.error).toBeNull();
    expect(replay1.data).toEqual(receipt1);

    // attempt_answers.feedback stays null & studentClient can read unlocked attempt_item_reviews
    const rawAns = await db.from("attempt_answers").select("feedback").eq("attempt_id", attempt1Id);
    expect(rawAns.data?.every((row) => row.feedback === null)).toBe(true);
    expect((await studentClient.from("attempt_item_reviews").select("exercise_item_id").eq("attempt_id", attempt1Id)).data).toHaveLength(3);

    // Second completed round preserves first_attempt_id and updates latest_attempt_id
    const attempt2Id = await createRound([vocabItems[0]]);
    const commit2 = await db.rpc("commit_vocab_game_submission", {
      p_attempt_id: attempt2Id,
      p_user_id: studentId,
      p_request: { gameMode: "type_word" } as Json,
      p_result: { ok: true, attemptId: attempt2Id, score: 1, maxScore: 1, items: [] } as Json,
      p_answers: [fullAnswers[0]] as Json,
      p_score: 1,
      p_max_score: 1,
    });
    expect(commit2.error).toBeNull();

    const comp = await studentClient
      .from("exercise_completions")
      .select("first_attempt_id, latest_attempt_id, exercise_version")
      .eq("exercise_id", vocabExId)
      .single();
    expect(comp.data).toEqual({
      first_attempt_id: attempt1Id,
      latest_attempt_id: attempt2Id,
      exercise_version: vocabRev,
    });
  });
});
