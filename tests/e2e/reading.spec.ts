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

test.describe("B1 Reading six-part experience end-to-end", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run reading paper E2E against a local project");

  const stamp = randomUUID();
  const courseSlug = `e2e-reading-paper-${stamp}`;
  let teacherId = "";
  let teacherEmail = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let skillId = "";
  let createdReadingSkill = false;
  let r01ExerciseId = "";
  let r02ExerciseId = "";
  let r05ExerciseId = "";
  let r06ExerciseId = "";

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    teacherEmail = `${prefix}reading-teacher-${stamp}@example.com`;
    const tRes = await db.auth.admin.createUser({
      email: teacherEmail,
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

    for (const [fileName, slugSuffix, assignId] of [
      ["reading-test-01.json", "r01", (id: string) => { r01ExerciseId = id; }],
      ["reading-test-02.json", "r02", (id: string) => { r02ExerciseId = id; }],
      ["reading-test-05.json", "r05", (id: string) => { r05ExerciseId = id; }],
      ["reading-test-06.json", "r06", (id: string) => { r06ExerciseId = id; }],
    ] as const) {
      const paperPath = join(process.cwd(), "content", "b1-preliminary", "reading", fileName);
      const paper = JSON.parse(readFileSync(paperPath, "utf8")) as StructuredExerciseImport;
      paper.courseSlug = courseSlug;
      paper.slug = `e2e-reading-${slugSuffix}-${stamp}`;
      const imported = await importExerciseDraft(db, paper, { id: teacherId, role: "teacher" });
      assignId(imported.exerciseId);
      if (slugSuffix === "r01" || slugSuffix === "r02") {
        await publishExercise(db, imported.exerciseId, { id: teacherId, role: "teacher" });
      }
    }
  });

  test.afterAll(async () => {
    const db = admin();
    if (studentId) await db.from("attempts").delete().eq("user_id", studentId);
    for (const id of [r01ExerciseId, r02ExerciseId, r05ExerciseId, r06ExerciseId].filter(Boolean)) {
      await db.from("exercises").delete().eq("id", id);
    }
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdReadingSkill && skillId) await db.from("skills").delete().eq("id", skillId);
    if (studentId) await db.auth.admin.deleteUser(studentId);
    if (teacherId) await db.auth.admin.deleteUser(teacherId);
  });

  test("manual submit restores accepted answers after a conflicting edit in another tab and allows retry", async ({
    page, context,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    const exercise = `/learn/exercises/${r01ExerciseId}`;
    await page.goto(exercise);
    await page.getByRole("button", { name: "Start test" }).click();
    const partTwo = /Part 2: Matching People to Descriptions/;
    await page.getByRole("button", { name: partTwo }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    await page.getByRole("button", { name: /Art Attack!/ }).click();
    await expect(page.getByText("Answers saved")).toBeVisible();
    await page.getByRole("button", { name: /Review & submit/ }).click();
    await expect(page.getByText("Answers saved")).toBeVisible();
    await expect(page.getByRole("button", { name: /Q6 · B · Art Attack!/ })).toBeVisible();

    // Move B after review has flushed its autosave. Only manual submission can now conflict.
    const other = await context.newPage();
    await other.goto(exercise);
    await other.getByRole("button", { name: partTwo }).click();
    // The resumed part opens at its first unanswered question (Q7).
    await other.getByRole("button", { name: "Previous question" }).click();
    await other.getByRole("button", { name: "Clear answer" }).click();
    await expect(other.getByText("Answers saved")).toBeVisible();
    await other.getByRole("button", { name: /Next question/ }).click();
    await other.getByRole("button", { name: /Art Attack!/ }).click();
    await expect(other.getByText("Answers saved")).toBeVisible();
    await other.close();

    const submit = page.getByRole("button", { name: "Submit test", exact: true });
    await submit.click();
    await expect(page.getByText("Each option can only be used once in this part.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Q6 · Unanswered/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Q7 · B · Art Attack!/ })).toBeVisible();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.getByText("Answered: 1 · Unanswered: 31")).toBeVisible();
  });

  test("completes all six parts on desktop with unique banks, Part 6 caret survival, reload recovery, and saved results", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    await page.goto(`/learn/exercises/${r01ExerciseId}`);
    await expect(page.getByRole("heading", { name: "B1 Preliminary Reading — Test 1" })).toBeVisible();
    await expect(page.getByText(/6 parts · 32 questions/)).toBeVisible();

    await page.getByLabel(/Duration in minutes/).fill("30");
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByLabel("Time remaining")).toContainText("Time remaining:");

    // Part 1 intro -> start -> Q1 prominent above notice, 3 choices A-C, Next moves focus to Q2.
    await expect(page.getByText("Part 1 of 6 · Questions 1–5 · 5 questions")).toBeVisible();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByRole("heading", { name: /Question 1 \(Mum's message to Anton\):/ })).toBeVisible();
    await expect(page.getByText("From: Mum · To: Anton")).toBeVisible();
    await expect(page.getByText("From: Nicola · To: Tina")).toHaveCount(0);
    await page
      .getByRole("button", { name: /Anton has to check his sister knows about the arrangements for getting home\./ })
      .click();
    await page.getByRole("button", { name: /Next question/ }).click();
    await expect(page.getByRole("heading", { name: /Question 2 — This film is/ })).toBeFocused();
    await expect(page.getByText("Film notice")).toBeVisible();
    await page.getByRole("button", { name: "Previous question" }).click();
    await expect(
      page.getByRole("button", { name: /Anton has to check his sister knows about the arrangements for getting home\./ }),
    ).toHaveAttribute("aria-pressed", "true");

    // Part 2 intro -> start -> assign B to Q6 -> Q7 sees B locked -> reload -> clear Q6 -> assign B to Q7.
    await page.getByRole("button", { name: /Part 2: Matching People to Descriptions/ }).click();
    await expect(page.getByText("Part 2 of 6 · Questions 6–10 · 5 questions")).toBeVisible();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByRole("heading", { name: /Rafa wants to produce artwork/ })).toBeVisible();
    await page.getByRole("button", { name: /Art Attack!/ }).click();
    await expect(page.getByText("Answers saved")).toBeVisible();

    await page.getByRole("button", { name: /Next question/ }).click();
    await expect(page.getByRole("heading", { name: /Simona enjoys creating art/ })).toBeVisible();
    const lockedB = page.getByRole("button", { name: /Used in Question 6/ });
    await expect(lockedB).toBeDisabled();

    // Reload and verify Part 2 Q6 lock persists on Q7.
    await page.reload();
    await expect(page.getByRole("heading", { name: /Simona enjoys creating art/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Used in Question 6/ })).toBeDisabled();

    // Return via Your answers to Q6, clear B, verify B is unlocked in Q7 across reload.
    await page.getByText(/Your answers · 1 of 5/).click();
    await page.getByRole("button", { name: /Question 6 · B · Art Attack!/ }).click();
    await page.getByRole("button", { name: "Clear answer" }).click();
    await expect(page.getByText("Answers saved")).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /Next question/ }).click();
    const unlockedB = page.getByRole("button", { name: /Art Attack!/ });
    await expect(unlockedB).toBeEnabled();
    await unlockedB.click();
    // Set Q6 back to B? Wait: Q7 now holds B, so assign H to Q7 and B to Q6 for grading verification!
    await page.getByRole("button", { name: /The Studio/ }).click();
    await page.getByRole("button", { name: "Previous question" }).click();
    await page.getByRole("button", { name: /Art Attack!/ }).click();

    // Part 3 intro -> start -> full article beside 1 question at a time -> edit via Your answers.
    await page.getByRole("button", { name: /Part 3: Reading Comprehension/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByRole("heading", { name: /Our Great Ocean Road adventure/ })).toBeVisible();
    await page.getByRole("button", { name: /he found out the route was very challenging\./ }).click();
    await page.getByRole("button", { name: /Next question/ }).click();
    await page.getByRole("button", { name: /worried that it might approach her\./ }).click();
    await page.getByText(/Your answers · 2 of 5/).click();
    await page.getByRole("button", { name: /Question 11 · D/ }).click();
    await expect(
      page.getByRole("button", { name: /^D he found out the route was very challenging\./ }),
    ).toHaveAttribute("aria-pressed", "true");

    // Part 4 intro -> start -> select gap 16, choose D -> gap 17 sees Used in 16 -> replace/clear frees letter.
    await page.getByRole("button", { name: /Part 4: Gapped Text/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByText("Sentence bank:")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Choose a sentence for gap 16" })).toBeVisible();
    await page.getByRole("button", { name: /In fact, the whole area was actually still covered in grass\./ }).click();
    await page.getByRole("button", { name: "Gap 17" }).click();
    await expect(page.getByRole("button", { name: /Used in 16/ })).toBeDisabled();
    await page.getByRole("button", { name: /Some people were a bit disappointed by that news\./ }).click();
    await page.getByRole("button", { name: "Gap 16" }).click();
    await page.getByRole("button", { name: "Clear gap" }).click();
    await page.getByRole("button", { name: "Gap 17" }).click();
    await expect(
      page.getByRole("button", { name: /In fact, the whole area was actually still covered in grass\./ }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Gap 16" }).click();
    await page.getByRole("button", { name: /In fact, the whole area was actually still covered in grass\./ }).click();

    // Part 5 intro -> start -> Question 21..26 groups -> picking Q21 updates only gap 21.
    await page.getByRole("button", { name: /Part 5: Multiple-Choice Cloze/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    for (let q = 21; q <= 26; q += 1) {
      await expect(page.getByText(`Question ${q}`, { exact: true })).toBeVisible();
    }
    const q21Group = page.getByRole("radiogroup", { name: "Question 21" });
    await q21Group.getByRole("radio", { name: /common/ }).click();
    await expect(page.getByRole("button", { name: "Gap 21" })).toContainText("21 · common");
    await expect(page.getByRole("button", { name: "Gap 22" })).toContainText("22 · ____");

    // Part 6 intro -> start -> passage last element, multiword warning, caret/focus survival across autosave.
    await page.getByRole("button", { name: /Part 6: Open Cloze/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByText(/Write ONE word directly into each numbered gap\./)).toBeVisible();
    const isLastArticle = await page
      .getByTestId("part-6-body")
      .evaluate((el) => el.lastElementChild?.tagName === "ARTICLE");
    expect(isLastArticle).toBe(true);

    const gap27 = page.getByLabel("Word for gap 27");
    await gap27.fill("not sure");
    await expect(page.getByText("Gap 27: enter one word only.")).toBeVisible();

    await gap27.fill("noxt");
    await expect(page.getByText("Answers saved")).toBeVisible();
    // Place caret after 'x' (index 3), wait/trigger middle edit across autosave, confirm focus & caret survive.
    await gap27.focus();
    await gap27.evaluate((el: HTMLInputElement) => el.setSelectionRange(3, 3));
    await page.keyboard.press("Backspace");
    await expect(gap27).toBeFocused();
    await expect(gap27).toHaveValue("not");
    const caretAfterEdit = await gap27.evaluate((el: HTMLInputElement) => el.selectionStart);
    expect(caretAfterEdit).toBe(2);

    await page.getByLabel("Word for gap 28").fill("in");
    await page.getByLabel("Word for gap 29").fill("where");
    await page.getByLabel("Word for gap 30").fill("did");
    await page.getByLabel("Word for gap 31").fill("why");
    await page.getByLabel("Word for gap 32").fill("have");
    // Switch part immediately to verify pending edits flush on part change.
    await page.getByRole("button", { name: /Part 1: Signs, Notices/ }).click();
    await expect(page.getByText("Answers saved")).toBeVisible();

    // Open final review -> verify counts -> explicit Submit test.
    await page.getByRole("button", { name: /Review & submit \(14\/32\)/ }).click();
    await expect(page.getByRole("heading", { name: "Review your answers before submitting" })).toBeVisible();
    await expect(page.getByText(/Answered: 14 of 32 · Unanswered: 18/)).toBeVisible();

    await page.getByRole("button", { name: "Submit test" }).click();
    await expect(page.getByText("14 / 32")).toBeVisible();
    await expect(page.getByText("Answered: 14 · Unanswered: 18")).toBeVisible();

    await page.getByRole("link", { name: "View latest result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    await expect(page.getByText("44%", { exact: true })).toBeVisible();
  });

  test("supports 320px mobile, dark theme, 200% zoom, keyboard flow, untimed mode, failed-save retry, and intro expiry", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    // 1. 320px mobile layout + dark theme + untimed mode on R02.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/learn/exercises/${r02ExerciseId}`);
    await page.locator("html").evaluate((el) => el.classList.add("dark"));
    await page.getByLabel(/Untimed practice/).check();
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByText("Untimed practice")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // Keyboard start part + select option in Part 1.
    await page.getByRole("button", { name: /Start part/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /Question 1/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // Failed-save simulation & Retry save recovery.
    let failOnce = true;
    await page.route(`**/learn/exercises/${r02ExerciseId}`, async (route) => {
      if (failOnce && route.request().method() === "POST") {
        failOnce = false;
        await route.abort("failed");
        return;
      }
      await route.continue();
    });
    await page.getByRole("button", { name: /Students should watch for announcements/ }).click();
    await expect(page.getByText(/Auto-save failed/)).toBeVisible();
    const retryBtn = page.getByRole("button", { name: "Retry save" });
    await expect(retryBtn).toBeVisible();
    await retryBtn.click();
    await expect(page.getByText("Answers saved")).toBeVisible();

    // Part 3 mobile jump links & Part 5 2-column layout without horizontal overflow.
    await page.getByRole("button", { name: /Part 3: Reading Comprehension/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByRole("link", { name: "Jump to question ↓" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to article ↑" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    await page.getByRole("button", { name: /Part 5: Multiple-Choice Cloze/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // 200% zoom simulation on 1280px desktop (640px CSS viewport width) keeps zero horizontal overflow.
    await page.setViewportSize({ width: 640, height: 450 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    await page.getByRole("button", { name: /Review & submit/ }).click();
    await page.getByRole("button", { name: "Submit test" }).click();
    await expect(page.getByText("1 / 32")).toBeVisible();

    // 2. Expiry while on a part introduction screen finalizes from saved answers.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("button", { name: "Start a new test" }).click();
    await page.getByLabel(/Timed test/).check();
    await page.getByLabel(/Duration in minutes/).fill("1");
    await page.getByRole("button", { name: "Start test" }).click();

    await page.getByRole("button", { name: /Start part/ }).click();
    await page.getByRole("button", { name: /Students should watch for announcements/ }).click();
    await expect(page.getByText("Answers saved")).toBeVisible();

    // Open Part 2 introduction screen, then expire the active attempt on the server.
    await page.getByRole("button", { name: /Part 2: Matching People/ }).click();
    await expect(page.getByText("Part 2 of 6 · Questions 6–10 · 5 questions")).toBeVisible();

    const db = admin();
    await db
      .from("attempts")
      .update({ expires_at: new Date(Date.now() - 120_000).toISOString() })
      .eq("user_id", studentId)
      .eq("exercise_id", r02ExerciseId)
      .is("submitted_at", null);

    await page.reload();
    await expect(page.getByText("Time expired — finalized from saved answers")).toBeVisible();
    await expect(page.getByText("1 / 32")).toBeVisible();
  });

  test("preserves resume position, intro/review targeting, mobile scroll-focus, keyboard flow, and zero hydration warnings", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    const db = admin();
    await db
      .from("attempts")
      .delete()
      .eq("user_id", studentId)
      .eq("exercise_id", r01ExerciseId);

    await page.goto(`/learn/exercises/${r01ExerciseId}`);
    await expect(page.getByRole("heading", { name: "B1 Preliminary Reading — Test 1" })).toBeVisible();

    await page.getByLabel(/Duration in minutes/).fill("30");
    await page.getByRole("button", { name: "Start test" }).click();

    // Countdown renders deterministically without React hydration mismatch across reload.
    await expect(page.getByLabel("Time remaining")).toContainText(/Time remaining:\s*(29|30):\d{2}/);
    await page.reload();
    await expect(page.getByLabel("Time remaining")).toContainText(/Time remaining:\s*(29|30):\d{2}/);

    const hydrationMessages = [...consoleErrors, ...pageErrors].filter((msg) =>
      /hydration|did not match|server.*client/i.test(msg),
    );
    expect(hydrationMessages).toEqual([]);

    // Part 1: selecting an answer without saved view state must not auto-advance to Q2.
    await page.evaluate(() => {
      window.name = "";
    });
    await page.reload();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByRole("heading", { name: /Question 1 \(Mum's message to Anton\):/ })).toBeVisible();
    await page
      .getByRole("button", { name: /Anton has to check his sister knows about the arrangements for getting home\./ })
      .click();
    await expect(page.getByText("Answers saved")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Question 1 \(Mum's message to Anton\):/ })).toBeVisible();

    // Final review preserves unvisited introductions and retains target question across Start part.
    await page.getByRole("button", { name: /Review & submit/ }).click();
    await expect(page.getByRole("region", { name: "Final review" })).toBeVisible();

    await page.getByRole("button", { name: /^Q24\b/ }).click();
    await expect(page.getByText(/Part 5 of 6/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Start part/ })).toBeVisible();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(
      page.getByRole("radiogroup", { name: "Question 24" }).getByRole("radio").first(),
    ).toBeFocused();

    await page.getByRole("button", { name: /Review & submit/ }).click();
    await page.getByRole("button", { name: /^Q30\b/ }).click();
    await expect(page.getByText(/Part 6 of 6/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Start part/ })).toBeVisible();
    await page.getByRole("button", { name: /Start part/ }).click();
    await expect(page.getByLabel("Word for gap 30")).toBeFocused();

    // Part 4 started once -> revisiting Q18 from Final review focuses Gap 18 directly.
    await page.getByRole("button", { name: /Part 4: Gapped Text/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    await page.getByRole("button", { name: /Review & submit/ }).click();
    await page.getByRole("button", { name: /^Q18\b/ }).click();
    await expect(page.getByRole("button", { name: "Gap 18" })).toBeFocused();

    // Mobile 320px Part 2: pressing Next question after scrolling to bottom of A-H bank reveals Q7 heading.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.getByRole("button", { name: /Part 2: Matching People/ }).click();
    await page.getByRole("button", { name: /Start part/ }).click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const nextQBtn = page.getByRole("button", { name: /Next question/ });
    await nextQBtn.focus();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("heading", { name: /Simona enjoys creating art/ })).toBeVisible();
    const q7HeadingBox = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        tagName: el.tagName,
        top: rect.top,
        bottom: rect.bottom,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(q7HeadingBox?.tagName).toBe("H3");
    expect(q7HeadingBox!.top).toBeGreaterThanOrEqual(0);
    expect(q7HeadingBox!.bottom).toBeLessThanOrEqual(640);
    expect(q7HeadingBox!.overflowX).toBeLessThanOrEqual(1);

    // Keyboard-only navigation across all six parts + zoom (200%) + light/dark overflow checks.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("button", { name: /Part 3: Reading Comprehension/ }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /Start part/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: /Our Great Ocean Road adventure/ })).toBeVisible();

    for (const partBtnName of [
      /^Part 1:/,
      /^Part 2:/,
      /^Part 4:/,
      /^Part 5:/,
      /^Part 6:/,
    ]) {
      await page.getByRole("button", { name: partBtnName }).focus();
      await page.keyboard.press("Enter");
    }
    await expect(page.getByLabel("Word for gap 27")).toBeVisible();

    for (const [width, height, zoom, tolerance] of [
      [1280, 900, "1", 1],
      [640, 450, "1", 1],
      [1280, 900, "2", 2],
      [320, 640, "1", 1],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const theme of ["light", "dark"] as const) {
        const overflow = await page.evaluate(
          ({ z, t }) => {
            document.documentElement.style.zoom = z;
            document.documentElement.classList.toggle("dark", t === "dark");
            return document.documentElement.scrollWidth - document.documentElement.clientWidth;
          },
          { z: zoom, t: theme },
        );
        expect(overflow).toBeLessThanOrEqual(tolerance);
      }
    }
    await page.evaluate(() => {
      document.documentElement.style.zoom = "";
      document.documentElement.classList.remove("dark");
    });
    await page.setViewportSize({ width: 1280, height: 900 });

    // Resume without saved view position with Q1-31 answered -> stays in Part 6 while typing Q32 across autosave.
    const { data: activeAttempt, error: attemptFetchErr } = await db
      .from("attempts")
      .select("id")
      .eq("user_id", studentId)
      .eq("exercise_id", r01ExerciseId)
      .is("submitted_at", null)
      .single();
    expect(attemptFetchErr).toBeNull();

    const { data: parts } = await db
      .from("exercise_parts")
      .select("id, position")
      .eq("exercise_id", r01ExerciseId);
    const partPos = new Map((parts ?? []).map((p) => [p.id, p.position]));
    const { data: items } = await db
      .from("exercise_items")
      .select("id, part_id, position, item_kind")
      .eq("exercise_id", r01ExerciseId)
      .eq("item_kind", "question");
    const sortedItems = [...(items ?? [])].sort(
      (a, b) =>
        (partPos.get(a.part_id ?? "") ?? 0) - (partPos.get(b.part_id ?? "") ?? 0) ||
        a.position - b.position,
    );
    expect(sortedItems).toHaveLength(32);

    const uniqueOpts = ["opt-a", "opt-b", "opt-c", "opt-d", "opt-e"];
    await db.from("attempt_answers").delete().eq("attempt_id", activeAttempt!.id);
    const seedRows = sortedItems.slice(0, 31).map((item, idx) => {
      const pPos = partPos.get(item.part_id ?? "") ?? 0;
      if (pPos === 6) {
        return { attempt_id: activeAttempt!.id, exercise_item_id: item.id, response: { text: "in" } };
      }
      if (pPos === 2) {
        return {
          attempt_id: activeAttempt!.id,
          exercise_item_id: item.id,
          response: { optionId: uniqueOpts[idx - 5] },
        };
      }
      if (pPos === 4) {
        return {
          attempt_id: activeAttempt!.id,
          exercise_item_id: item.id,
          response: { optionId: uniqueOpts[idx - 15] },
        };
      }
      return {
        attempt_id: activeAttempt!.id,
        exercise_item_id: item.id,
        response: { optionId: "opt-a" },
      };
    });
    const { error: seedErr } = await db.from("attempt_answers").insert(seedRows);
    expect(seedErr).toBeNull();

    await page.evaluate(() => {
      window.name = "";
    });
    await page.reload();

    const gap32Input = page.getByLabel("Word for gap 32");
    await expect(gap32Input).toBeVisible();
    await expect(gap32Input).toBeFocused();
    await gap32Input.pressSequentially("nearly", { delay: 60 });
    await expect(page.getByText("Answers saved")).toBeVisible();
    await expect(gap32Input).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("x");
    await expect(gap32Input).toHaveValue("nearxly");
    await expect(gap32Input).toBeFocused();
    // Workspace must remain in Part 6 rather than auto-advancing to Final review.
    await expect(page.getByRole("region", { name: "Final review" })).toHaveCount(0);
    await expect(gap32Input).toBeVisible();
  });

  for (const paper of [5, 6]) {
    test(`previews Reading Test ${paper} as a draft and grades the corrected learner copy`, async ({ page }) => {
      test.setTimeout(60_000);
      const exerciseId = paper === 5 ? r05ExerciseId : r06ExerciseId;
      const title = `B1 Preliminary Reading — Test ${paper}`;
      const profiles = paper === 5
        ? [/Neil and his family.*car park/, /Jack and Henry/, /Salma and Katia/, /Anna and her family/, /Sylvie's family/]
        : [/Jasmine.*eat outside/, /Peter.*Nell/, /Maria.*environment/, /John.*ingredients/, /Samuel and Mark/];
      const matches = paper === 5
        ? [/South Beach/, /Holly Bay/, /Silver Sands/, /Barmouth Beach/, /Minton Strand/]
        : [/Davidson's/, /Stafford's/, /Hallwick's/, /Barton's/, /Ford and Madecroft's/];

      await page.goto("/login");
      await page.getByLabel("Email").fill(teacherEmail);
      await page.getByLabel("Password").fill(PASSWORD);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/teacher$/, { timeout: 30_000 });
      await page.goto(`/teacher/exercises/${exerciseId}/preview`);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByText("Staff Preview (Read-Only)")).toBeVisible();
      await expect(page.getByText("Draft", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: /^Part 2:/ }).click();
      for (const profile of profiles) await expect(page.getByText(profile)).toBeVisible();
      await publishExercise(admin(), exerciseId, { id: teacherId, role: "teacher" });

      await page.context().clearCookies();
      await page.goto("/login");
      await page.getByLabel("Email").fill(studentEmail);
      await page.getByLabel("Password").fill(PASSWORD);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
      await page.goto(`/learn/exercises/${exerciseId}`);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await page.getByLabel(/Untimed practice/).check();
      await page.getByRole("button", { name: "Start test" }).click();
      await page.getByRole("button", { name: /Start part/ }).click();
      if (paper === 6) {
        await page.getByRole("button", { name: /Next question/ }).click();
        await expect(page.getByText(/CYCLE PARK\s+BEHIND BUILDING/)).toBeVisible();
      }
      await page.getByRole("button", {
        name: paper === 5 ? /Mrs Evans wants everyone to practise/ : /You will prevent people entering/,
      }).click();

      await page.getByRole("button", { name: /^Part 2:/ }).click();
      await page.getByRole("button", { name: /Start part/ }).click();
      for (const [index, profile] of profiles.entries()) {
        if (index > 0) await page.getByRole("button", { name: /Next question/ }).click();
        await expect(page.getByRole("heading", { name: profile })).toBeVisible();
        await page.getByRole("button", { name: matches[index] }).click();
      }

      await page.getByRole("button", { name: /^Part 4:/ }).click();
      await page.getByRole("button", { name: /Start part/ }).click();
      await page.getByRole("button", {
        name: paper === 5 ? /And it's actually based on a simple/ : /And there was a difference between the two/,
      }).click();

      await page.getByRole("button", { name: /^Part 5:/ }).click();
      await page.getByRole("button", { name: /Start part/ }).click();
      await page.getByRole("radiogroup", { name: "Question 21" })
        .getByRole("radio", { name: paper === 5 ? /\bput\b/ : /\bimagine\b/ }).click();

      await page.getByRole("button", { name: /^Part 6:/ }).click();
      await page.getByRole("button", { name: /Start part/ }).click();
      const words = paper === 5
        ? ["for", "much", "since", "one", "are", "be"]
        : ["an", "no", "from", "every", "spite", "my"];
      for (const [index, word] of words.entries()) {
        await page.getByLabel(`Word for gap ${27 + index}`).fill(word);
      }
      await expect(page.getByText("Answers saved")).toBeVisible();
      await page.getByRole("button", { name: /Review & submit/ }).click();
      await page.getByRole("button", { name: "Submit test" }).click();
      await expect(page.getByText("14 / 32")).toBeVisible();
    });
  }
});
