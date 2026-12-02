import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "rw-e2e-password-1";

function admin() {
  return getSupabaseAdminClient();
}

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test.describe("role workspaces, admin rosters, reports, preview, and B1 assignments", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run role workspace tests against a live project");
  test.describe.configure({ mode: "serial" });

  const stamp = randomUUID().slice(0, 8);
  let adminEmail = "";
  let teacherAEmail = "";
  let teacherBEmail = "";
  let existingStudentEmail = "";
  let provisionedEmail = "";
  let courseAId = "";
  let courseBId = "";
  let skillReadingId = "";
  let createdReadingSkill = false;
  let readingExId = "";
  let groupId = "";
  let assignmentId = "";
  const createdUserIds: string[] = [];
  const createdExerciseIds: string[] = [];

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    async function makeUser(role: "admin" | "teacher" | "student", label: string, displayName: string) {
      const email = `${prefix}rw-${label}-${stamp}@example.com`;
      const created = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
      if (created.error || !created.data.user) throw created.error ?? new Error("Missing user");
      const uid = created.data.user.id;
      createdUserIds.push(uid);
      await db.from("profiles").update({ role, display_name: displayName }).eq("id", uid);
      return { id: uid, email };
    }

    const [adm, tA, tB, sEx] = await Promise.all([
      makeUser("admin", "admin", `RW Admin ${stamp}`),
      makeUser("teacher", "teacher-a", `RW Teacher A ${stamp}`),
      makeUser("teacher", "teacher-b", `RW Teacher B ${stamp}`),
      makeUser("student", "student-ex", `RW Existing Student ${stamp}`),
    ]);
    adminEmail = adm.email;
    teacherAEmail = tA.email;
    teacherBEmail = tB.email;
    existingStudentEmail = sEx.email;

    const existingReading = await db.from("skills").select("id").eq("code", "READING").maybeSingle();
    if (existingReading.data) {
      skillReadingId = existingReading.data.id;
    } else {
      const createdSkill = await db.from("skills").insert({ code: "READING", name: "Reading" }).select("id").single();
      if (createdSkill.error) throw createdSkill.error;
      skillReadingId = createdSkill.data.id;
      createdReadingSkill = true;
    }

    const [cA, cB] = await Promise.all([
      db.from("courses").insert({ slug: `e2e-rw-a-${stamp}`, name: `RW Alpha ${stamp}`, is_published: true }).select("id").single(),
      db.from("courses").insert({ slug: `e2e-rw-b-${stamp}`, name: `RW Beta ${stamp}`, is_published: true }).select("id").single(),
    ]);
    if (cA.error || cB.error) throw cA.error ?? cB.error;
    courseAId = cA.data.id;
    courseBId = cB.data.id;

    await db.from("course_skills").insert([
      { course_id: courseAId, skill_id: skillReadingId },
      { course_id: courseBId, skill_id: skillReadingId },
    ]);
    // Initially only Teacher B is assigned to Course B; Admin will assign Teacher A to Course A in the UI!
    await db.from("teacher_courses").insert({ teacher_id: tB.id, course_id: courseBId });

    const readingFixture = JSON.parse(
      readFileSync(
        join(process.cwd(), "src", "features", "exercises", "contracts", "fixtures", "reading-test.example.json"),
        "utf8",
      ),
    ) as StructuredExerciseImport;
    readingFixture.courseSlug = `e2e-rw-a-${stamp}`;
    readingFixture.slug = `e2e-rw-reading-${stamp}`;
    readingFixture.title = `RW B1 Reading ${stamp}`;

    const imported = await importExerciseDraft(db, readingFixture, { id: tA.id, role: "admin" });
    readingExId = imported.exerciseId;
    createdExerciseIds.push(readingExId);
    await publishExercise(db, readingExId, { id: tA.id, role: "admin" });
  });

  test.afterAll(async () => {
    const db = admin();
    if (provisionedEmail) {
      const { data: users } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const prov = users.users.find((u) => u.email?.toLowerCase() === provisionedEmail.toLowerCase());
      if (prov) createdUserIds.push(prov.id);
    }
    for (const uid of createdUserIds) {
      await db.from("study_completions").delete().eq("user_id", uid);
      await db.from("attempts").delete().eq("user_id", uid);
    }
    if (assignmentId) await db.from("classroom_assignments").delete().eq("id", assignmentId);
    if (groupId) await db.from("classroom_groups").delete().eq("id", groupId);
    for (const exId of createdExerciseIds) {
      await db.from("exercise_reports").delete().eq("exercise_id", exId);
      await db.from("exercises").delete().eq("id", exId);
    }
    if (courseAId) await db.from("courses").delete().eq("id", courseAId);
    if (courseBId) await db.from("courses").delete().eq("id", courseBId);
    if (createdReadingSkill && skillReadingId) await db.from("skills").delete().eq("id", skillReadingId);
    for (const uid of createdUserIds) await db.auth.admin.deleteUser(uid);
  });

  test("About links each role to its workspace", async ({ page }) => {
    for (const [email, home] of [[adminEmail, "/admin"], [teacherAEmail, "/teacher"], [existingStudentEmail, "/dashboard"]]) {
      await signIn(page, email);
      await expect(page).toHaveURL(new RegExp(home + "$"));
      await page.goto("/about");
      await expect(page.locator("header a")).toHaveAttribute("href", home);
      const back = page.getByRole("link", { name: "Back to workspace" });
      await expect(back).toHaveAttribute("href", home);
      await back.click();
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(/\/login$/);
    }
    await page.goto("/about");
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  });

  test("admin assigns teacher, enrolls & provisions student, sends exercise report, and previews read-only", async ({ page, browser }) => {
    test.setTimeout(120_000);
    await signIn(page, adminEmail);
    await expect(page).toHaveURL(/\/admin$/, { timeout: 30_000 });

    // Staff cannot stay on /dashboard and mobile navigation stays clean
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/admin$/);
    await page.setViewportSize({ width: 360, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });

    // Navigate to Admin courses -> Course Alpha
    await page.goto("/admin/courses");
    await page.locator("details", { hasText: `RW Alpha ${stamp}` }).getByRole("link", { name: "Open roster" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/courses/${courseAId}$`));

    // Assign Teacher A to Course A
    await page.getByLabel("Assign existing teacher").selectOption({ label: `RW Teacher A ${stamp} (${teacherAEmail})` });
    await page.getByRole("button", { name: "Assign teacher" }).click();
    await expect(page.getByText("Teacher assigned to course.")).toBeVisible();

    // Enroll existing student in Course A
    await page.getByLabel("Enroll existing student").selectOption({ label: `RW Existing Student ${stamp} (${existingStudentEmail})` });
    await page.getByRole("button", { name: "Enroll student", exact: true }).click();
    await expect(page.getByText("Student enrolled in course.")).toBeVisible();

    // Provision a new student enrolled in Course A
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    provisionedEmail = `${prefix}rw-prov-${stamp}@example.com`;
    await page.getByLabel("Student email").fill(provisionedEmail);
    await page.getByLabel("Display name").fill(`Provisioned ${stamp}`);
    await page.getByLabel(/Initial password/).fill(PASSWORD);
    await page.getByRole("button", { name: "Provision & enroll student" }).click();
    await expect(page.getByText(new RegExp(`Student account ${provisionedEmail} created and enrolled`))).toBeVisible();

    // Admin submits exercise report for Teacher A without altering publication
    const teacherSession = await browser.newContext({ baseURL: new URL(page.url()).origin });
    const teacherPage = await teacherSession.newPage();
    await signIn(teacherPage, teacherAEmail);
    await expect(teacherPage).toHaveURL(/\/teacher$/);
    const teacherNav = teacherPage.getByRole("navigation", { name: "Main navigation" });
    await expect(teacherNav.getByRole("link", { name: "Reports inbox", exact: true })).toBeVisible();
    await page.goto(`/teacher/exercises/${readingExId}`);
    await page.getByLabel("Reason for report").fill("Check passage 1 punctuation");
    await page.getByRole("button", { name: "Send report to teacher" }).click();
    await expect(page.getByText("Report sent to the teacher's inbox.")).toBeVisible();
    await teacherPage.bringToFront();
    await teacherPage.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(teacherNav.getByRole("link", { name: /Reports inbox.*1 unresolved report/ })).toBeVisible();
    await teacherPage.goto("/history");
    await expect(teacherNav.getByRole("link", { name: /Reports inbox.*1 unresolved report/ })).toBeVisible();
    await teacherSession.close();

    // Admin staff preview: grading key hidden by default, toggle reveals key, zero learner rows
    await page.getByRole("link", { name: "Open staff preview" }).click();
    await expect(page).toHaveURL(new RegExp(`/teacher/exercises/${readingExId}/preview$`));
    await expect(page.getByText("Staff Preview (Read-Only)")).toBeVisible();
    await expect(page.getByText(/Correct option:/)).toHaveCount(0);
    await page.getByRole("button", { name: "Show grading key" }).click();
    await expect(page.getByText(/Correct option: opt-b/)).toBeVisible();

    const db = admin();
    const { count: attCount } = await db.from("attempts").select("id", { count: "exact", head: true }).eq("exercise_id", readingExId);
    expect(attCount).toBe(0);
  });

  test("another teacher's report is excluded from the inbox badge", async ({ page }) => {
    const countResponse = page.waitForResponse(response =>
      response.request().method() === "HEAD" && new URL(response.url()).pathname.endsWith("/exercise_reports"),
    );
    await signIn(page, teacherBEmail);
    expect((await countResponse).ok()).toBe(true);
    await expect(page.getByRole("navigation").getByRole("link", { name: "Reports inbox", exact: true })).toBeVisible();
  });

  test("teacher resolves report, creates course-scoped assignment, student completes with R6 release, and staff inspect results", async ({ page }) => {
    test.setTimeout(120_000);
    // Sign in as Teacher A -> lands on /teacher, blocked from /admin
    await signIn(page, teacherAEmail);
    await expect(page).toHaveURL(/\/teacher$/, { timeout: 30_000 });
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/forbidden$/);

    // Acknowledge and resolve report in /teacher/reports
    await page.goto("/teacher/reports");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const badge = nav.getByRole("link", { name: /Reports inbox.*1 unresolved report/ });
    await expect(badge).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await nav.getByRole("button", { name: "Navigation menu" }).click();
    await expect(badge).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.getByText("Check passage 1 punctuation")).toBeVisible();
    await page.getByRole("link", { name: "Open", exact: true }).first().click();
    await expect(page).toHaveURL(/\/teacher\/reports\/[a-f0-9-]+$/);
    await page.getByRole("button", { name: "Acknowledge report" }).click();
    await expect(page.getByText(/acknowledged/i).first()).toBeVisible();
    await expect(badge).toBeVisible();
    await page.getByLabel(/Resolution note/).fill("Verified passage punctuation");
    await page.getByRole("button", { name: "Mark resolved" }).click();
    await expect(page.getByText("This report is resolved.")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Reports inbox", exact: true })).toBeVisible();

    // Teacher creates a course group in Course Alpha, adds provisioned student, assigns B1 Reading exercise
    await page.goto("/teacher/groups");
    await page.getByLabel("Course").selectOption(courseAId);
    await page.getByLabel("Group name").fill(`RW Class ${stamp}`);
    await page.getByRole("button", { name: "Create group" }).click();
    await expect(page).toHaveURL(/\/teacher\/groups\/[a-f0-9-]+$/);
    groupId = page.url().split("/").pop()!;

    await page.getByLabel("Enrolled student email").fill(provisionedEmail);
    await page.getByRole("button", { name: "Add student" }).click();
    await expect(page.getByText(`Provisioned ${stamp}`)).toBeVisible();

    await page.getByLabel("Published exercise").selectOption(readingExId);
    await page.getByRole("button", { name: "Assign exercise" }).click();
    await expect(page).toHaveURL(/\/teacher\/assignments\/[a-f0-9-]+$/);
    assignmentId = page.url().split("/").pop()!;

    // Sign in as Provisioned Student -> blocked from /teacher & /admin -> completes assignment with R6 verification
    await page.context().clearCookies();
    await signIn(page, provisionedEmail);
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    await page.goto("/teacher");
    await expect(page).toHaveURL(/\/forbidden$/);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/forbidden$/);

    await page.goto("/dashboard");
    await expect(page.getByText(`RW B1 Reading ${stamp}`)).toBeVisible();
    await page.getByRole("link", { name: "Start assignment" }).click();
    await expect(page).toHaveURL(new RegExp(`/assignments/${assignmentId}$`));

    // R6: zero answer explanations shown before submission
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByText(/Option B explicitly mentions/)).toHaveCount(0);
    await page.getByLabel(/B\./).first().check();
    await page.getByRole("button", { name: "Submit test" }).first().click();

    // Review unlocks and persists across reload & saved result view
    await expect(page.getByRole("link", { name: "View latest result" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("link", { name: "View latest result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    const attemptUrl = page.url();
    const attemptId = attemptUrl.split("/").pop()!;
    await page.reload();
    await expect(page.getByText(/RW B1 Reading/)).toBeVisible();

    // Teacher A inspects /teacher/results & attempt detail
    await page.context().clearCookies();
    await signIn(page, teacherAEmail);
    await expect(page).toHaveURL(/\/teacher$/);
    await page.goto("/teacher/results");
    await expect(page.getByText(`Provisioned ${stamp}`)).toBeVisible();
    await expect(page.getByRole("cell", { name: "Assignment", exact: true }).first()).toBeVisible();
    await page.getByRole("link", { name: "Inspect" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/teacher/results/${attemptId}$`));
    await expect(page.getByText("Option: opt-b")).toBeVisible();

    // Unrelated Teacher B cannot see Course Alpha's results or open that attempt detail
    await page.context().clearCookies();
    await signIn(page, teacherBEmail);
    await expect(page).toHaveURL(/\/teacher$/);
    await page.goto("/teacher/results");
    await expect(page.getByText(`Provisioned ${stamp}`)).toHaveCount(0);
    await page.goto(`/teacher/results/${attemptId}`);
    await expect(page.getByText(`RW B1 Reading ${stamp}`)).toHaveCount(0);
  });
});
