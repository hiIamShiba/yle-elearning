import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const enabled = process.env.E2E_CLASSROOM === "1";
const count = process.env.CLASSROOM_REHEARSAL_STUDENTS === "10" ? 10 : 4;
const password = "e2e-classroom-password-1";
const fixture = { users: [] as {id: string; email: string; name: string}[], groupId: "", assignmentId: "", exerciseId: "", exerciseTitle: "", transcripts: [] as string[] };
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", {name: "Sign in", exact: true}).click();
  await expect(page).toHaveURL(/\/(dashboard|teacher)$/, {timeout: 30_000});
}
async function fillAnswers(page: Page, correct: boolean) {
  for (let i = 0; i < fixture.transcripts.length; i++) await page.getByLabel(`Your answer for item ${i + 1}`).fill(correct ? fixture.transcripts[i] : "incorrect answer");
}
async function submit(page: Page, correct: boolean) {
  await fillAnswers(page, correct);
  await page.getByRole("button", {name: "Submit answers"}).click();
  await expect(page.getByRole("status")).toContainText(`Overall score: ${correct ? 100 : 0}%`, {timeout: 60_000});
}

test.describe("classroom live rehearsal", () => {
  test.skip(!enabled, "Set E2E_CLASSROOM=1 to run the classroom rehearsal against live services");
  test.describe.configure({mode: "serial"});
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");
    const db = getSupabaseAdminClient();
    const skill = await db.from("skills").select("id").eq("code", "LISTENING").single();
    if (skill.error) throw skill.error;
    const exercise = await db.from("exercises").select("id, title, course_id").eq("skill_id", skill.data.id).eq("slug", "listening-dictation-001").eq("exercise_type", "dictation").eq("source_provider", "original").eq("permission_status", "owned").eq("is_published", true).single();
    if (exercise.error) throw exercise.error;
    fixture.exerciseId = exercise.data.id;
    fixture.exerciseTitle = exercise.data.title;
    const items = await db.from("exercise_items").select("id, position").eq("exercise_id", fixture.exerciseId).order("position");
    if (items.error || !items.data.length) throw items.error ?? new Error("Seed exercise has no items");
    const keys = await db.from("answer_keys").select("exercise_item_id, answer").in("exercise_item_id", items.data.map(item => item.id));
    if (keys.error) throw keys.error;
    fixture.transcripts = items.data.map(item => {
      const answer = keys.data.find(key => key.exercise_item_id === item.id)?.answer;
      if (!answer || typeof answer !== "object" || Array.isArray(answer) || typeof answer.transcript !== "string") throw new Error("Missing seed transcript");
      return answer.transcript;
    });
    for (let index = 0; index <= count; index++) {
      const email = `${prefix}classroom-${randomUUID()}@example.com`;
      const name = index === 0 ? "Classroom teacher" : `Classroom student ${String(index).padStart(2, "0")}`;
      const user = await db.auth.admin.createUser({email, password, email_confirm: true});
      if (user.error || !user.data.user) throw user.error ?? new Error("No fixture user");
      fixture.users.push({id: user.data.user.id, email, name});
      const profile = await db.from("profiles").update({role: index === 0 ? "teacher" : "student", display_name: name}).eq("id", user.data.user.id);
      if (profile.error) throw profile.error;
      if (index === 0) {
        await db.from("teacher_courses").insert({ teacher_id: user.data.user.id, course_id: exercise.data.course_id });
      } else {
        await db.from("enrollments").insert({ user_id: user.data.user.id, course_id: exercise.data.course_id, status: "active" });
      }
    }
  });
  test.afterAll(async () => {
    const db = getSupabaseAdminClient();
    // IDs come from this run only. Delete attempts before the assignment and group.
    if (fixture.assignmentId) {
      const attempts = await db.from("attempts").select("id").eq("assignment_id", fixture.assignmentId);
      if (attempts.error) throw attempts.error;
      for (const attempt of attempts.data) { const result = await db.from("attempts").delete().eq("id", attempt.id); if (result.error) throw result.error; }
      const assignment = await db.from("classroom_assignments").delete().eq("id", fixture.assignmentId);
      if (assignment.error) throw assignment.error;
    }
    if (fixture.groupId) {
      const members = await db.from("classroom_members").delete().eq("group_id", fixture.groupId);
      if (members.error) throw members.error;
      const group = await db.from("classroom_groups").delete().eq("id", fixture.groupId);
      if (group.error) throw group.error;
    }
    for (const user of fixture.users) { const result = await db.auth.admin.deleteUser(user.id); if (result.error) throw result.error; }
  });
  test("teacher assigns a lesson and learners independently submit and retry", async ({browser}) => {
    test.setTimeout(count === 10 ? 600_000 : 360_000);
    const contexts: BrowserContext[] = [];
    try {
      const teacherContext = await browser.newContext(); contexts.push(teacherContext);
      const teacher = await teacherContext.newPage();
      await login(teacher, fixture.users[0].email);
      await teacher.goto("/teacher/groups");
      await teacher.getByLabel("Group name").fill(`Rehearsal ${randomUUID()}`);
      await teacher.getByRole("button", {name: "Create group"}).click();
      await expect(teacher).toHaveURL(/\/teacher\/groups\/[0-9a-f-]+$/, {timeout: 30_000});
      fixture.groupId = teacher.url().split("/").pop()!;
      for (const user of fixture.users.slice(1)) {
        await teacher.getByLabel("Enrolled student email").fill(user.email);
        await teacher.getByRole("button", {name: "Add student"}).click();
        await expect(teacher.getByText(user.name, {exact: true})).toBeVisible({timeout: 30_000});
      }
      await teacher.getByLabel("Published exercise").selectOption(fixture.exerciseId);
      await teacher.getByRole("button", {name: "Assign exercise"}).click();
      await expect(teacher).toHaveURL(/\/teacher\/assignments\/[0-9a-f-]+$/, {timeout: 30_000});
      fixture.assignmentId = teacher.url().split("/").pop()!;
      await expect(teacher.getByText("Awaiting submission", {exact: true})).toHaveCount(count);
      const pages = await Promise.all(fixture.users.slice(1).map(async (user, index) => {
        const context = await browser.newContext(index === 0 ? {viewport: {width: 390, height: 844}} : {}); contexts.push(context);
        const page = await context.newPage(); await login(page, user.email);
        const response = await page.request.get(`/assignments/${fixture.assignmentId}`);
        expect(response.status()).toBe(200);
        const html = await response.text();
        await page.getByRole("link", {name: "Start assignment"}).click();
        for (const transcript of fixture.transcripts) expect(html).not.toContain(transcript);
        await expect(page).toHaveURL(new RegExp(`/assignments/${fixture.assignmentId}$`));
        return page;
      }));
      await pages[0].evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 280_000; });
      let renewals = 0;
      await pages[0].route("**/assignments/**", async route => {
        if (route.request().method() === "POST" && route.request().headers()["next-action"]) renewals++;
        await route.continue();
      });
      await Promise.all(pages.map(async page => {
        const audio = page.locator("audio").first();
        await page.getByRole("button", {name: "Play", exact: true}).first().click();
        await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => !a.paused), {timeout: 30_000}).toBe(true);
        await page.getByRole("button", {name: "Stop", exact: true}).first().click();
        await page.getByRole("button", {name: /Replay|Play/, exact: true}).first().click();
        await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => !a.paused), {timeout: 30_000}).toBe(true);
        await page.getByRole("button", {name: "Stop", exact: true}).first().click();
      }));
      expect(renewals).toBeGreaterThan(0);
      await Promise.all(pages.slice(0, -1).map(page => submit(page, false)));
      await teacher.reload();
      await expect(teacher.locator("tbody").getByText("Completed", {exact: true})).toHaveCount(count - 1);
      await expect(teacher.getByText("Awaiting submission", {exact: true})).toHaveCount(1);
      if (count === 10) {
        await Promise.all(pages.slice(0, -1).map(page => page.getByRole("button", {name: "Try again"}).click()));
        await Promise.all(pages.map(page => submit(page, false)));
      } else await submit(pages[count - 1], false);
      // Reloading and resending identical answers reuses the submission receipt.
      await pages[0].reload(); await submit(pages[0], false);
      const db = getSupabaseAdminClient();
      const beforeRetry = await db.from("attempts").select("id").eq("assignment_id", fixture.assignmentId).eq("user_id", fixture.users[1].id);
      expect(beforeRetry.error).toBeNull(); expect(beforeRetry.data).toHaveLength(count === 10 ? 2 : 1);
      await pages[0].getByRole("button", {name: "Try again"}).click(); await submit(pages[0], true);
      const afterRetry = await db.from("attempts").select("id").eq("assignment_id", fixture.assignmentId).eq("user_id", fixture.users[1].id);
      expect(afterRetry.error).toBeNull(); expect(afterRetry.data).toHaveLength(count === 10 ? 3 : 2);
      await pages[0].getByRole("button", {name: "Sign out"}).click();
      await login(pages[0], fixture.users[1].email);
      await Promise.all(pages.map(async (page, index) => {
        await page.goto("/history");
        await expect(page.getByRole("link", {name: fixture.exerciseTitle, exact: true})).toHaveCount(index === 0 ? (count === 10 ? 3 : 2) : (count === 10 && index < count - 1 ? 2 : 1));
        await expect(page.getByText(index === 0 ? "100%" : "0%", {exact: true}).first()).toBeVisible();
      }));
      const originalAttempt = afterRetry.data![0].id;
      for (let retry = 1; retry <= 2; retry++) {
        await pages[0].goto(`/history/${originalAttempt}`);
        await pages[0].getByRole("link", {name: "Practice again"}).click();
        await expect(pages[0]).toHaveURL(/retry=[0-9a-f-]+/);
        await submit(pages[0], true);
        await pages[0].reload();
        await submit(pages[0], true);
        const saved = await db.from("attempts").select("id").eq("assignment_id", fixture.assignmentId).eq("user_id", fixture.users[1].id);
        expect(saved.error).toBeNull();
        expect(saved.data).toHaveLength((count === 10 ? 3 : 2) + retry);
      }
      await teacher.screenshot({path: ".tmp/qa/classroom-teacher.png", fullPage: true});
      await pages[0].goto("/dashboard");
      await pages[0].screenshot({path: ".tmp/qa/classroom-student-mobile.png", fullPage: true});
      expect(await pages[0].evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await teacher.reload();
      await expect(teacher.locator("tbody").getByText("Completed", {exact: true})).toHaveCount(count);
      for (const [index, user] of fixture.users.slice(1).entries()) {
        const row = teacher.getByRole("row").filter({hasText: user.name});
        await expect(row).toContainText("Completed");
        await expect(row).toContainText(index === 0 ? "100%" : "0%");
      }
    } finally { await Promise.all(contexts.map(context => context.close())); }
  });
});
