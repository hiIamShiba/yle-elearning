import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createToneWavBuffer, VALID_PNG_BYTES } from "./listening-media";

export const sentences = [
  "Mina packed three sandwiches.",
  "Theo carried blue umbrellas.",
  "We crossed the bridge.",
  "Everyone waited outside school.",
];
export const lessonTitle = "Listening Test 1 · Part 1 · Dictation";
const recording = createToneWavBuffer(30);
const password = `Practice-${randomUUID()}`;

export function required<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw result.error;
  if (result.data == null) throw new Error("Missing fixture data");
  return result.data;
}

function check(result: { error: unknown }) {
  if (result.error) throw result.error;
}

export async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(dashboard|teacher)$/, { timeout: 30_000 });
}

// The digital runner requires a full 7/6/6/6 paper. Only Part 1 shares the dictation asset.
function listeningPaper(courseSlug: string, audio: string[], images: string[]) {
  const parts = audio.map((audioObjectKey, index) => ({
    partKey: `part-${index + 1}`, position: index + 1, title: `Part ${index + 1}`, audioObjectKey,
    stimulus: index === 2
      ? { kind: "passage", paragraphs: [14, 15, 16, 17, 18, 19].map(n => `Stop (${n}) ____`) }
      : { kind: "none" },
  }));
  const items = Array.from({ length: 25 }, (_, index) => {
    const position = index + 1;
    const part = position <= 7 ? 1 : position <= 13 ? 2 : position <= 19 ? 3 : 4;
    const item = { position, stableKey: `q-${position}`, partKey: `part-${part}`, itemKind: "question" };
    if (part === 3) {
      return {
        ...item,
        content: { kind: "short_text", stem: "Name the stop.", maxWords: 2 },
        answerKey: {
          answer: { acceptedAnswers: ["Market"] },
          scoringConfig: { mode: "normalized_text", ignoreCase: true, ignorePunctuation: true, trimWhitespace: true },
        },
      };
    }
    const options = ["A", "B", "C"].map((label, i) => ({
      id: `option-${i}`, label, text: ["Bus", "Train", "Bike"][i],
      ...(part === 1 && { imageObjectKey: images[i], imageAlt: `Picture ${label}` }),
    }));
    return {
      ...item,
      content: { kind: "single_choice", stem: "How did they travel?", options },
      answerKey: { answer: { correctOptionId: "option-0" }, scoringConfig: { mode: "exact_option" } },
    };
  });
  return {
    courseSlug, skillCode: "LISTENING", exerciseType: "listening_test", slug: "paper",
    title: "Listening Test 1", source: { provider: "original", permissionStatus: "owned", sourceUrl: null },
    parts, items,
  };
}

export async function createSharedRecording(page: Page, cleanup: (() => Promise<void>)[]) {
  const db = getSupabaseAdminClient();
  const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
  if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");
  async function account(role: "student" | "teacher") {
    const email = `${prefix}shared-${randomUUID()}@example.com`;
    const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    const user = created.data.user;
    cleanup.push(async () => check(await db.auth.admin.deleteUser(user.id)));
    check(await db.from("profiles").update({ role, display_name: "Shared recording " + role }).eq("id", user.id));
    return { id: user.id, role, email };
  }
  const teacher = await account("teacher");
  const student = await account("student");
  const other = await account("student");
  const courseSlug = `e2e-shared-${randomUUID()}`;
  const skill = required(await db.from("skills").select("id").eq("code", "LISTENING").single());
  const course = required(await db.from("courses").insert({
    slug: courseSlug, name: "Shared recording course", is_published: true,
  }).select("id").single());
  const course_id = course.id;
  cleanup.push(async () => check(await db.from("courses").delete().eq("id", course_id)));
  check(await db.from("course_skills").insert({ course_id, skill_id: skill.id }));
  check(await db.from("teacher_courses").insert({ course_id, teacher_id: teacher.id }));
  check(await db.from("enrollments").insert({ course_id, user_id: student.id, status: "active" }));

  const folder = `courses/${courseSlug}/LISTENING/paper`;
  const audio = Array.from({ length: 4 }, () => `${folder}/audio/${randomUUID()}.wav`);
  const images = Array.from({ length: 3 }, () => `${folder}/images/${randomUUID()}.png`);
  const assets = required(await db.from("media_assets").insert([
    ...audio.map(object_key => ({
      object_key, created_by: teacher.id, mime_type: "audio/wav", upload_state: "ready",
      asset_kind: "audio", size_bytes: recording.length, duration_ms: 30_000,
    })),
    ...images.map(object_key => ({
      object_key, created_by: teacher.id, mime_type: "image/png", upload_state: "ready",
      asset_kind: "image", size_bytes: VALID_PNG_BYTES.length,
    })),
  ]).select("id,object_key"));
  cleanup.push(async () => check(await db.from("media_assets").delete().in("id", assets.map(a => a.id))));
  cleanup.push(async () => check(await db.from("exercises").delete().eq("course_id", course_id)));
  const paper = listeningPaper(courseSlug, audio, images);
  const { exerciseId: paperId } = await importExerciseDraft(db, paper, teacher);
  const { exerciseId: lessonId } = await importExerciseDraft(db, {
    courseSlug, skillCode: "LISTENING", exerciseType: "dictation", slug: "paper-part-1-dictation",
    title: lessonTitle, instructions: "Listen and type.", source: paper.source, audio: { objectKey: audio[0] },
    items: sentences.map((transcript, i) => ({
      transcript, position: i + 1, startMs: (i + 1) * 3000, endMs: (i + 1) * 3000 + 1500,
      scoring: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true },
    })),
  }, teacher);
  check(await db.from("exercises").update({ is_published: true }).eq("id", paperId));
  const lesson = required(await db.from("exercises").update({ is_published: true }).eq("id", lessonId)
    .select("content_revision").single());
  async function publishStudy(enabled: boolean) {
    check(await db.rpc("publish_dictation_study", {
      p_exercise_id: lessonId, p_content_revision: lesson.content_revision, p_enabled: enabled,
      p_lines: sentences.map((study_text, i) => ({ position: i + 1, study_text })),
    }));
  }
  await publishStudy(true);
  cleanup.push(async () => check(await db.from("attempts").delete().eq("user_id", student.id)));
  await page.context().route(`**/${folder}/**`, async route => {
    const image = route.request().url().includes("/images/");
    const body = image ? VALID_PNG_BYTES : recording;
    const range = route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
    await route.fulfill({
      status: range ? 206 : 200,
      body: body.subarray(start, end + 1),
      contentType: image ? "image/png" : "audio/wav",
      headers: {
        "Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes",
        ...(range && { "Content-Range": `bytes ${start}-${end}/${body.length}` }),
      },
    });
  });
  await signIn(page, student.email);
  return {
    db, teacher, student, other, courseId: course_id, paperId, lessonId, publishStudy,
    catalog: `/learn/courses/${courseSlug}/LISTENING`,
    sharedAssetId: assets.find(a => a.object_key === audio[0])!.id, audioKey: audio[0],
  };
}
