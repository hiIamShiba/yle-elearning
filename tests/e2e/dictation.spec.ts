import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";

// The seed's recording is borrowed read-only; its asset and object are never changed or deleted.
const SEED_KEY = "courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav";
const RUN = process.env.E2E_DICTATION === "1";
const PASSWORD = "e2e-password-1";
const transcript = ["Mabel paints quiet villages.", "Curious neighbours gather plums."];
const answers = ["Mabel paints quiet", "Curious neighbours gather"];
const ids = { student: "", skill: "", exercise: "", segments: [] as string[], items: [] as string[] };
let email = "";
let firstSegment = { start: 0, end: 0 };

test.describe("dictation against live services", () => {
  test.skip(!RUN, "Set E2E_DICTATION=1 to run dictation tests against a live project");
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    const admin = getSupabaseAdminClient();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");
    const stamp = randomUUID();
    email = `${prefix}dictation-${stamp}@example.com`;
    const { data: user, error: userError } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
    if (userError || !user.user) throw userError ?? new Error("No user returned");
    ids.student = user.user.id;
    const { data: asset, error: assetError } = await admin.from("media_assets").select("id, duration_ms").eq("object_key", SEED_KEY).eq("upload_state", "ready").single();
    if (assetError || !asset || !asset.duration_ms || asset.duration_ms < 3000) throw assetError ?? new Error("Seeded dictation audio of at least three seconds is required; run pnpm seed:content");
    const { data: seedSkill, error: seedSkillError } = await admin.from("skills").select("id").eq("code", "LISTENING").single();
    if (seedSkillError) throw seedSkillError;
    const { data: seedExercise, error: seedExerciseError } = await admin.from("exercises").select("id").eq("skill_id", seedSkill.id).eq("slug", "listening-dictation-001").eq("exercise_type", "dictation").single();
    if (seedExerciseError) throw seedExerciseError;
    const { data: seedItems, error: seedItemsError } = await admin.from("exercise_items").select("position, media_segment_id").eq("exercise_id", seedExercise.id).in("position", [2, 3]).order("position");
    if (seedItemsError || seedItems?.length !== 2 || seedItems.some(item => !item.media_segment_id)) throw seedItemsError ?? new Error("Seed segments unavailable");
    const { data: seedSegments, error: seedSegmentsError } = await admin.from("media_segments").select("id, start_ms, end_ms").eq("media_asset_id", asset.id).in("id", seedItems.map(item => item.media_segment_id!));
    if (seedSegmentsError || seedSegments?.length !== 2) throw seedSegmentsError ?? new Error("Seed segments do not reference the expected audio");
    const segments = seedItems.map(item => seedSegments.find(segment => segment.id === item.media_segment_id)!);
    if (segments[0].start_ms <= 0) throw new Error("Expected a non-zero seed segment start");
    firstSegment = { start: segments[0].start_ms / 1000, end: segments[0].end_ms / 1000 };
    const { data: skill, error: skillError } = await admin.from("skills").insert({ code: `E2E-DICTATION-${stamp}`, name: "E2E dictation skill" }).select("id").single();
    if (skillError) throw skillError;
    ids.skill = skill.id;
    const { data: exercise, error: exerciseError } = await admin.from("exercises").insert({ skill_id: ids.skill, slug: `e2e-dictation-${stamp}`, title: "E2E dictation exercise", exercise_type: "dictation", is_published: true }).select("id").single();
    if (exerciseError) throw exerciseError;
    ids.exercise = exercise.id;
    // Record each ID immediately so teardown can recover even from partial setup.
    for (let i = 0; i < 2; i++) {
      const { data: segment, error: segmentError } = await admin.from("media_segments").insert({ media_asset_id: asset.id, start_ms: segments[i].start_ms, end_ms: segments[i].end_ms, position: i + 1 }).select("id").single();
      if (segmentError) throw segmentError;
      ids.segments.push(segment.id);
      const { data: item, error: itemError } = await admin.from("exercise_items").insert({ exercise_id: ids.exercise, position: i + 1, content: {}, media_segment_id: segment.id }).select("id").single();
      if (itemError) throw itemError;
      ids.items.push(item.id);
      const { error: keyError } = await admin.from("answer_keys").insert({ exercise_item_id: item.id, answer: { transcript: transcript[i] }, scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true } });
      if (keyError) throw keyError;
    }
  });

  test.afterAll(async () => {
    const admin = getSupabaseAdminClient();
    // No unfiltered deletes, even if setup failed. Stop on errors rather than losing ownership.
    if (ids.student) {
      const { error } = await admin.from("attempts").delete().eq("user_id", ids.student);
      if (error) throw error;
    }
    if (ids.exercise) {
      const { error } = await admin.from("exercises").delete().eq("id", ids.exercise);
      if (error) throw error;
    }
    if (ids.segments.length) {
      const { error } = await admin.from("media_segments").delete().in("id", ids.segments);
      if (error) throw error;
    }
    if (ids.skill) {
      const { error } = await admin.from("skills").delete().eq("id", ids.skill);
      if (error) throw error;
    }
    if (ids.student) {
      const { error } = await admin.auth.admin.deleteUser(ids.student);
      if (error) throw error;
    }
  });

  test("student plays a segment, submits and persists graded answers", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    const response = await page.goto(`/learn/exercises/${ids.exercise}`);
    expect(response?.status()).toBe(200);
    const html = await response!.text();
    for (const word of ["Mabel", "paints", "quiet", "villages", "Curious", "neighbours", "gather", "plums"]) expect(html.toLowerCase()).not.toContain(word.toLowerCase());
    const audio = page.locator("audio").first();
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => ({ duration: a.duration, error: a.error?.code ?? null })), { timeout: 30_000 }).toMatchObject({ error: null, duration: expect.any(Number) });
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.duration), { timeout: 30_000 }).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement, start) => !a.paused && a.currentTime >= start, firstSegment.start), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement, start) => a.paused && Math.abs(a.currentTime - start) < 0.15, firstSegment.start), { timeout: 10_000 }).toBe(true);
    for (let i = 0; i < 2; i++) await page.getByLabel(`Your answer for item ${i + 1}`).fill(answers[i]);
    await page.getByRole("button", { name: "Submit answers" }).click();
    await expect(page.getByRole("status")).toContainText("Overall score: 75%", { timeout: 30_000 });
    for (const text of transcript) await expect(page.getByText(text, { exact: false })).toBeVisible();
    await expect(page.getByLabel("Missing: villages")).toBeVisible();
    await expect(page.getByLabel("Missing: plums")).toBeVisible();
    const admin = getSupabaseAdminClient();
    const { data: attempt, error } = await admin.from("attempts").select("id, user_id, exercise_id, score, submitted_at").eq("user_id", ids.student).eq("exercise_id", ids.exercise).single();
    expect(error).toBeNull();
    expect(attempt).toMatchObject({ user_id: ids.student, exercise_id: ids.exercise });
    expect(attempt?.submitted_at).toBeTruthy();
    expect(Number(attempt?.score)).toBeCloseTo(3 / 4);
    const { data: persisted, error: answersError } = await admin.from("attempt_answers").select("exercise_item_id, response").eq("attempt_id", attempt!.id);
    expect(answersError).toBeNull();
    expect(persisted).toHaveLength(2);
    for (let i = 0; i < 2; i++) expect(persisted).toContainEqual({ exercise_item_id: ids.items[i], response: { text: answers[i] } });
  });
});
