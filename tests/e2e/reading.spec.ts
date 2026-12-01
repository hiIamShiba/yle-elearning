import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-reading-password-1";

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

test.describe("R01 reading paper end-to-end flow", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run reading paper E2E against a local project");

  const stamp = randomUUID();
  const courseSlug = `e2e-reading-paper-${stamp}`;
  let teacherId = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let skillId = "";
  let createdReadingSkill = false;
  let exerciseId = "";

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}reading-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentEmail = `${prefix}reading-student-${stamp}@example.com`;
    const sRes = await db.auth.admin.createUser({
      email: studentEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (sRes.error || !sRes.data.user) throw sRes.error ?? new Error("No student");
    studentId = sRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: "E2E Reading Paper Course", is_published: true })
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

    const paperPath = join(
      process.cwd(),
      "content",
      "b1-preliminary",
      "reading",
      "reading-test-01.json",
    );
    const paper = JSON.parse(readFileSync(paperPath, "utf8")) as StructuredExerciseImport;
    paper.courseSlug = courseSlug;
    paper.slug = `e2e-reading-paper-${stamp}`;

    const imported = await importExerciseDraft(db, paper, { id: teacherId, role: "teacher" });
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

  test("completes single-choice, matching, and open-cloze items across reload and grades accurately", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    await page.goto(`/learn/exercises/${exerciseId}`);
    await expect(page.getByRole("heading", { name: "B1 Preliminary Reading — Test 1" })).toBeVisible();
    await expect(page.getByText(/6 parts · 32 questions/)).toBeVisible();

    await page.getByLabel(/Duration in minutes/).fill("30");
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByLabel("Time remaining")).toContainText("Time remaining:");

    // Part 1 Notice Q1 (single_choice).
    await expect(page.getByText("From: Mrs Hoskins · To: All students")).toBeVisible();
    await page
      .getByLabel("A. Anton has to check his sister knows about the arrangements for getting home.")
      .check();

    // Part 2 Matching Q6.
    await page.getByRole("button", { name: /Part 2: Matching People to Descriptions/ }).click();
    await page.getByLabel(/Rafa wants to produce artwork/).selectOption("opt-b");

    // Part 6 Open Cloze Q27-32.
    await page.getByRole("button", { name: /Part 6: Open Cloze/ }).click();
    await page.getByLabel(/Gap \(27\)/).fill("not");
    await page.getByLabel(/Gap \(28\)/).fill("in");
    await page.getByLabel(/Gap \(29\)/).fill("where");
    await page.getByLabel(/Gap \(30\)/).fill("did");
    await page.getByLabel(/Gap \(31\)/).fill("why");
    await page.getByLabel(/Gap \(32\)/).fill("have");
    await expect(page.getByText("Answers saved")).toBeVisible();

    // Reload and confirm timer and all 8 saved answers across Parts 1, 2, and 6 persist.
    await page.reload();
    await expect(page.getByLabel("Time remaining")).toContainText("Time remaining:");
    await expect(page.getByRole("button", { name: /Part 1: Signs, Notices & Short Messages \(Q1–5\) \(1\/5\)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Part 2: Matching People to Descriptions \(Q6–10\) \(1\/5\)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Part 6: Open Cloze \(Q27–32\) \(6\/6\)/ })).toBeVisible();

    await page.getByRole("button", { name: "Submit test" }).first().click();
    await expect(page.getByText("8 / 32")).toBeVisible();
    await expect(page.getByText("Answered: 8 · Unanswered: 24")).toBeVisible();

    await page.getByRole("link", { name: "View latest result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    await expect(page.getByText("25%", { exact: true })).toBeVisible();
    const saved = page.locator("article");
    await expect(saved.nth(0)).toContainText("Question 1 (Mum's message to Anton)");
    await expect(saved.nth(0)).toContainText("A. Anton has to check his sister knows about the arrangements for getting home.");
    await expect(saved.nth(0)).toContainText("Mum asks Anton to make sure his sister remembers that Dad is collecting her.");
    await expect(saved.nth(1)).toContainText("No response");
    await expect(saved.nth(5)).toContainText("Art Attack! — Learn how to create pictures");
    await page.getByText("Part 1: Signs, Notices & Short Messages (Q1–5)", { exact: true }).click();
    await expect(page.getByText("From: Mum · To: Anton", { exact: true })).toBeVisible();
  });
});
