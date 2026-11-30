import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-multi-password-1";

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

test.describe("multi-exercise learner and teacher flow", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run multi-exercise E2E against a local project");

  const stamp = randomUUID();
  const courseSlug = `e2e-multi-${stamp}`;
  let teacherId = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let exerciseId = "";
  let createdReadingSkill = false;
  let skillId = "";

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}multi-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher user");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentEmail = `${prefix}multi-student-${stamp}@example.com`;
    const sRes = await db.auth.admin.createUser({
      email: studentEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (sRes.error || !sRes.data.user) throw sRes.error ?? new Error("No student user");
    studentId = sRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: "E2E Multi-Exercise Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const existingSkill = await db.from("skills").select("id").eq("code", "READING").maybeSingle();
    if (existingSkill.data) {
      skillId = existingSkill.data.id;
    } else {
      const createdSkill = await db.from("skills").insert({ code: "READING", name: "Reading" }).select("id").single();
      if (createdSkill.error) throw createdSkill.error;
      skillId = createdSkill.data.id;
      createdReadingSkill = true;
    }

    const link = await db.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
    if (link.error) throw link.error;

    await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await db.from("enrollments").insert({ user_id: studentId, course_id: courseId, status: "active" });

    const fixturePath = join(
      process.cwd(),
      "src",
      "features",
      "exercises",
      "contracts",
      "fixtures",
      "reading-test.example.json",
    );
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as StructuredExerciseImport;
    fixture.courseSlug = courseSlug;
    fixture.slug = `e2e-reading-${stamp}`;

    const imported = await importExerciseDraft(db, fixture, { id: teacherId, role: "teacher" });
    exerciseId = imported.exerciseId;
    await publishExercise(db, exerciseId, { id: teacherId, role: "teacher" });
  });

  test.afterAll(async () => {
    const db = admin();
    if (studentId) await db.from("attempts").delete().eq("user_id", studentId);
    if (exerciseId) await db.from("exercises").delete().eq("id", exerciseId);
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdReadingSkill && skillId) await db.from("skills").delete().eq("id", skillId);
    if (studentId) await db.auth.admin.deleteUser(studentId);
    if (teacherId) await db.auth.admin.deleteUser(teacherId);
  });

  test("navigates from course catalog to structured exercise, submits, and inspects saved result", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    await page.goto(`/learn/courses/${courseSlug}/READING`);
    const targetCard = page.getByRole("article").filter({ has: page.locator(`a[href="/learn/exercises/${exerciseId}"]`) });
    await expect(targetCard.getByRole("heading", { name: "Example Reading Test" })).toBeVisible();
    await targetCard.getByRole("link", { name: "Start practice" }).click();
    await expect(page).toHaveURL(new RegExp(`/learn/exercises/${exerciseId}$`));

    await page.getByRole("button", { name: "Start test" }).click();
    await page.getByLabel("B. Turn off phone sounds and avoid bringing food.").check();
    await page.getByRole("button", { name: /Part 2: Matching Clubs/ }).click();
    await page.getByLabel(/Minh enjoys drawing/).selectOption("club-b");
    await page.getByRole("button", { name: /Part 6: Open Cloze/ }).click();
    await page.getByLabel(/Gap \(1\)/).fill("up");
    await page.getByRole("button", { name: "Submit test" }).first().click();

    await expect(page.getByText("3 / 3")).toBeVisible();
    await page.getByRole("link", { name: "View latest result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await expect(page.getByText("Correct", { exact: true })).toHaveCount(3);
    const db = admin();
    const unpublished = await db.from("exercises").update({ is_published: false }).eq("id", exerciseId);
    if (unpublished.error) throw unpublished.error;
    const edited = await db.from("exercise_items").update({ prompt: "Revised draft prompt" })
      .eq("exercise_id", exerciseId).eq("position", 1);
    if (edited.error) throw edited.error;
    await page.reload();
    await expect(page.getByText("What must visitors do in the Quiet Study Room?", { exact: true })).toBeVisible();
    await expect(page.getByText("Revised draft prompt")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Practice again" })).toHaveCount(0);
  });
});
