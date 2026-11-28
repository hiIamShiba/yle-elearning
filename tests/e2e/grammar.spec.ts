import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-grammar-password-1";

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

test.describe("grammar learn and relative clauses exercise bank", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run grammar E2E against a local project");

  const stamp = randomUUID();
  const courseSlug = `e2e-grammar-${stamp}`;
  let teacherId = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let skillId = "";
  let createdGrammarSkill = false;
  let learnExerciseId = "";
  let bankExerciseId = "";

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}grammar-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentEmail = `${prefix}grammar-student-${stamp}@example.com`;
    const sRes = await db.auth.admin.createUser({
      email: studentEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (sRes.error || !sRes.data.user) throw sRes.error ?? new Error("No student");
    studentId = sRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: "E2E Grammar Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const existingSkill = await db.from("skills").select("id").eq("code", "GRAMMAR").maybeSingle();
    if (existingSkill.data) {
      skillId = existingSkill.data.id;
    } else {
      const createdSkill = await db.from("skills").insert({ code: "GRAMMAR", name: "Grammar" }).select("id").single();
      if (createdSkill.error) throw createdSkill.error;
      skillId = createdSkill.data.id;
      createdGrammarSkill = true;
    }
    const link = await db.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
    if (link.error) throw link.error;

    await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await db.from("enrollments").insert({ user_id: studentId, course_id: courseId, status: "active" });

    const grammarDir = join(process.cwd(), "content", "b1-preliminary", "grammar");
    const learnPayload = JSON.parse(
      readFileSync(join(grammarDir, "relative-clauses-learn.json"), "utf8"),
    ) as StructuredExerciseImport;
    const bankPayload = JSON.parse(
      readFileSync(join(grammarDir, "relative-clauses-bank.json"), "utf8"),
    ) as StructuredExerciseImport;

    const learnSlug = `e2e-grammar-learn-${stamp}`;
    const bankSlug = `e2e-grammar-bank-${stamp}`;

    learnPayload.courseSlug = courseSlug;
    learnPayload.slug = learnSlug;
    learnPayload.settings = { ...learnPayload.settings, linkedBankSlug: bankSlug };

    bankPayload.courseSlug = courseSlug;
    bankPayload.slug = bankSlug;
    bankPayload.settings = { ...bankPayload.settings, linkedLessonSlug: learnSlug };

    const importedLearn = await importExerciseDraft(db, learnPayload, { id: teacherId, role: "teacher" });
    learnExerciseId = importedLearn.exerciseId;
    await publishExercise(db, learnExerciseId, { id: teacherId, role: "teacher" });

    const importedBank = await importExerciseDraft(db, bankPayload, { id: teacherId, role: "teacher" });
    bankExerciseId = importedBank.exerciseId;
    await publishExercise(db, bankExerciseId, { id: teacherId, role: "teacher" });
  });

  test.afterAll(async () => {
    const db = admin();
    if (studentId) {
      await db.from("study_completions").delete().eq("user_id", studentId);
      await db.from("attempts").delete().eq("user_id", studentId);
    }
    for (const id of [learnExerciseId, bankExerciseId].filter(Boolean)) {
      await db.from("exercises").delete().eq("id", id);
    }
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdGrammarSkill && skillId) await db.from("skills").delete().eq("id", skillId);
    if (studentId) await db.auth.admin.deleteUser(studentId);
    if (teacherId) await db.auth.admin.deleteUser(teacherId);
  });

  test("allows direct Exercise bank access, italic cues, self-check gating, and Learn checkpoint", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    // Direct access to Exercise bank from Grammar skill page without forcing Learn first.
    await page.goto(`/learn/courses/${courseSlug}/GRAMMAR`);
    await expect(page.getByRole("heading", { name: "Relative Clauses — Exercise Bank" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Relative Clauses — Learn" })).toBeVisible();

    await page.goto(`/learn/exercises/${bankExerciseId}`);
    await expect(page.locator("em", { hasText: "The man used to be an athlete" })).toBeVisible();

    // Worksheet 1: verify R6 blocks partial save and withholds accepted answers until ALL sections are finished.
    const inputs = page.getByPlaceholder("Write the combined sentence...");
    await inputs.nth(0).fill("She worked for a man who used to be an athlete.");
    await page.getByRole("button", { name: "Save section" }).click();
    await expect(page.getByText(/Answer every item in this section before saving/)).toBeVisible();

    const w1Count = await inputs.count();
    for (let i = 0; i < w1Count; i++) {
      await inputs.nth(i).fill("She worked for a man who used to be an athlete.");
    }
    await page.getByRole("button", { name: "Save section" }).click();
    await expect(page.getByText("Progress: 1 of 10 sections saved")).toBeVisible();
    await expect(page.getByText("Correct! Accepted:")).toHaveCount(0);

    // Switch to G01 Section III (self_check): model answers stay withheld while other sections remain.
    await page.getByRole("button", { name: /Section III: Combine Sentences — Easy/ }).click();
    await expect(page.getByText("Reviewed model answers")).toHaveCount(0);
    await page.getByRole("button", { name: "Save section" }).click();
    await expect(page.getByText(/Answer every item in this section before saving/)).toBeVisible();
    await expect(page.getByText("Reviewed model answers")).toHaveCount(0);

    // Open Learn session, mark theory read, complete 5-question checkpoint, and follow bank link.
    await page.goto(`/learn/exercises/${learnExerciseId}`);
    await page.getByRole("button", { name: "Mark theory read" }).click();
    await expect(page.getByRole("status").first()).toBeVisible();

    const fieldsets = page.locator("fieldset");
    await fieldsets.nth(0).getByRole("radio", { name: "B. whose" }).check();
    await fieldsets.nth(1).getByRole("radio", { name: "B. The town in which my parents live is peaceful." }).check();
    await fieldsets.nth(2).getByRole("radio", { name: "A. who" }).check();
    await fieldsets.nth(3).getByRole("radio", { name: "C. to get" }).check();
    await page.getByPlaceholder("Type one word...").fill("where");
    await page.getByRole("button", { name: "Submit checkpoint" }).click();

    await expect(page.getByText("Checkpoint saved: 5 / 5")).toBeVisible();
    await page.getByRole("link", { name: /Open full Exercise bank/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`/learn/exercises/${bankExerciseId}$`));
  });
});
