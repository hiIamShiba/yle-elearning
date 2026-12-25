import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-listening-password-1";

const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function createToneWavBuffer(durationSeconds = 2, freqHz = 440, sampleRate = 8000): Buffer {
  const numSamples = Math.floor(durationSeconds * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 0.1 * 32767;
    buf.writeInt16LE(Math.round(sample), 44 + i * 2);
  }
  return buf;
}

test.describe("Digital B1 Listening end-to-end flow", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run digital Listening E2E against an isolated project");

  const stamp = randomUUID();
  const courseSlug = `e2e-listening-${stamp}`;
  const exerciseSlug = `e2e-listening-paper-${stamp}`;
  let teacherId = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let skillId = "";
  let createdListeningSkill = false;
  let exerciseId = "";
  const audioKeyByPart = new Map<string, string>();
  const createdAssetIds: string[] = [];

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}listening-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentEmail = `${prefix}listening-student-${stamp}@example.com`;
    const sRes = await db.auth.admin.createUser({
      email: studentEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (sRes.error || !sRes.data.user) throw sRes.error ?? new Error("No student");
    studentId = sRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: "E2E Digital Listening Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const existingSkill = await db.from("skills").select("id").eq("code", "LISTENING").maybeSingle();
    if (existingSkill.data) {
      skillId = existingSkill.data.id;
    } else {
      const createdSkill = await db.from("skills").insert({ code: "LISTENING", name: "Listening" }).select("id").single();
      if (createdSkill.error) throw createdSkill.error;
      skillId = createdSkill.data.id;
      createdListeningSkill = true;
    }
    await db.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
    await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await db.from("enrollments").insert({ user_id: studentId, course_id: courseId, status: "active" });

    const paperPath = join(process.cwd(), "content", "b1-preliminary", "listening", "listening-test-01.json");
    const paper = JSON.parse(readFileSync(paperPath, "utf8")) as StructuredExerciseImport;
    paper.courseSlug = courseSlug;
    paper.slug = exerciseSlug;

    const assetRows: Array<{
      object_key: string;
      mime_type: string;
      asset_kind: "audio" | "image";
      size_bytes: number;
      duration_ms: number | null;
      upload_state: "ready";
      created_by: string;
    }> = [];

    for (const part of paper.parts) {
      const uid = randomUUID();
      const key = `courses/${courseSlug}/LISTENING/${exerciseSlug}/audio/${uid}.mp3`;
      part.audioObjectKey = key;
      audioKeyByPart.set(part.partKey, uid);
      assetRows.push({
        object_key: key,
        mime_type: "audio/mpeg",
        asset_kind: "audio",
        size_bytes: 32000,
        duration_ms: 2500,
        upload_state: "ready",
        created_by: teacherId,
      });
    }

    for (const item of paper.items) {
      if (item.content.kind === "single_choice") {
        for (const opt of item.content.options) {
          if (opt.imageObjectKey) {
            const key = `courses/${courseSlug}/LISTENING/${exerciseSlug}/images/${randomUUID()}.png`;
            opt.imageObjectKey = key;
            assetRows.push({
              object_key: key,
              mime_type: "image/png",
              asset_kind: "image",
              size_bytes: VALID_PNG_BYTES.byteLength,
              duration_ms: null,
              upload_state: "ready",
              created_by: teacherId,
            });
          }
        }
      }
    }

    const insertedAssets = await db.from("media_assets").insert(assetRows).select("id");
    if (insertedAssets.error) throw insertedAssets.error;
    for (const row of insertedAssets.data ?? []) createdAssetIds.push(row.id);

    const imported = await importExerciseDraft(db, paper, { id: teacherId, role: "teacher" });
    exerciseId = imported.exerciseId;
    await db.from("exercises").update({ is_published: true }).eq("id", exerciseId);
  });

  test.afterAll(async () => {
    const db = admin();
    if (studentId) await db.from("attempts").delete().eq("user_id", studentId);
    if (exerciseId) await db.from("exercises").delete().eq("id", exerciseId);
    if (createdAssetIds.length) await db.from("media_assets").delete().in("id", createdAssetIds);
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdListeningSkill && skillId) await db.from("skills").delete().eq("id", skillId);
    if (studentId) await db.auth.admin.deleteUser(studentId);
    if (teacherId) await db.auth.admin.deleteUser(teacherId);
  });

  test("plays continuous 4-track sequence with independent navigation, early-finish guard, 403 renewal, final cutoff, and 7/6/6/6 scores", async ({
    page,
  }) => {
    const tones = [
      createToneWavBuffer(2.5, 440),
      createToneWavBuffer(2.5, 523),
      createToneWavBuffer(2.5, 659),
      createToneWavBuffer(2.5, 784),
    ];
    let part3Requests = 0;

    await page.route(new RegExp(`${exerciseSlug}/images/.*\\.png(\\?|$)`, "i"), async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: {
          "Content-Length": String(VALID_PNG_BYTES.byteLength),
          "Access-Control-Allow-Origin": "*",
        },
        body: VALID_PNG_BYTES,
      });
    });

    await page.route(new RegExp(`${exerciseSlug}/audio/.*\\.mp3(\\?|$)`, "i"), async (route) => {
      const url = route.request().url();
      const part3Seg = audioKeyByPart.get("part-3") ?? "";
      let body = tones[0]!;
      if (part3Seg && url.includes(part3Seg)) {
        part3Requests += 1;
        if (part3Requests === 1) {
          await route.fulfill({ status: 403, body: "Expired" });
          return;
        }
        body = tones[2]!;
      } else if (url.includes(audioKeyByPart.get("part-2") ?? "__none__")) {
        body = tones[1]!;
      } else if (url.includes(audioKeyByPart.get("part-4") ?? "__none__")) {
        body = tones[3]!;
      }

      await route.fulfill({
        status: 200,
        contentType: "audio/wav",
        headers: {
          "Accept-Ranges": "bytes",
          "Content-Length": String(body.length),
          "Access-Control-Allow-Origin": "*",
        },
        body,
      });
    });

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    await page.goto(`/learn/exercises/${exerciseId}`);
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("button", { name: "Play" })).toBeFocused();
    await expect(page.locator("[data-testid^='picture-option-']")).toHaveCount(3);
    await expect(page.getByRole("button", { name: /^Pause$/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Stop$/i })).toHaveCount(0);

    await page.getByRole("button", { name: "Play" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("listening-status-label")).toContainText("Audio is Playing");

    await page.getByRole("radio", { name: /Three round burgers/ }).check();
    await page.getByRole("button", { name: "Audio volume" }).click();
    await page.getByLabel("Volume level").fill("0.5");
    await page.getByRole("button", { name: "Audio volume" }).click();

    await page.getByRole("button", { name: "Finish test" }).click();
    await expect(page.getByTestId("listening-wait-notice")).toContainText("Please wait until the recording ends");

    await page.getByRole("button", { name: /Part 4/ }).click();
    await page.getByRole("button", { name: /Question 25,/ }).click();
    await page.getByRole("button", { name: "Next question" }).click();
    await expect(page.getByTestId("listening-wait-notice")).toContainText("Please wait until the recording ends");

    await page.getByRole("button", { name: /Part 3/ }).click();
    await expect(page.getByTestId("gap-input-14")).toHaveValue("");
    await page.getByTestId("gap-input-14").fill("rainforest");
    await page.getByTestId("gap-input-18").fill("six");

    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 812 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at ${width}px`).toBe(false);
    }

    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(page.getByRole("heading", { name: "The recording has ended" })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole("alert")).toContainText("22 unanswered questions");
    await expect(page.getByRole("button", { name: "Return to test" })).toHaveCount(0);

    await page.getByRole("button", { name: "Submit test" }).click();
    await expect(page.getByRole("heading", { name: "You’ve finished the test" })).toBeVisible();
    await expect(page.getByTestId("paper-total-score")).toContainText("3/25");
    await expect(page.getByTestId("part-score-1")).toContainText("1/7");
    await expect(page.getByTestId("part-score-2")).toContainText("0/6");
    await expect(page.getByTestId("part-score-3")).toContainText("2/6");
    await expect(page.getByTestId("part-score-4")).toContainText("0/6");

    await page.getByRole("link", { name: "View detailed result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    await expect(page.getByText("12%", { exact: true })).toBeVisible();
  });
});
