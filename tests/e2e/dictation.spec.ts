import { randomUUID } from "node:crypto";

import { CopyObjectCommand } from "@aws-sdk/client-s3";
import { expect, test, type Page, type Route } from "@playwright/test";

import { deleteObject } from "@/lib/media/storage";
import { getR2BucketName, getR2Client } from "@/lib/r2/client";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";

// Copy the seed into an owned fixture object; the seed itself is never modified.
const SEED_KEY = "courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav";
const RUN = process.env.E2E_DICTATION === "1";
const PASSWORD = "e2e-password-1";
const transcript = ["Mabel paints quiet villages.", "Curious neighbours gather plums."];
const answers = ["Mabel paints quiet", "Curious neighbours gather"];
const ids = { student: "", asset: "", exercise: "", items: [] as string[] };
let email = "";
let firstSegment = { start: 0, end: 0 };

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}
async function openExercise(page: Page) {
  const response = await page.goto(`/learn/exercises/${ids.exercise}`);
  expect(response?.status()).toBe(200);
}
function dictationItem(page: Page, position: number) {
  // Scope alerts to the item, not Next's page-wide route announcer (also role=alert).
  return page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: `Item ${position}`, exact: true }),
  });
}
function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}
async function expireClientUrl(page: Page) {
  await page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 280_000; });
}
async function interceptActions(page: Page, handler: (route: Route) => Promise<void>) {
  await page.route("**/learn/exercises/**", async route => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await handler(route);
    else await route.continue();
  });
}

test.describe("dictation against live services", () => {
  test.skip(!RUN, "Set E2E_DICTATION=1 to run dictation tests against a live project");
  test.describe.configure({ mode: "default" });

  test.beforeAll(async () => {
    test.setTimeout(120_000);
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
    const { data: seedExercise, error: seedExerciseError } = await admin.from("exercises").select("id, course_id").eq("skill_id", seedSkill.id).eq("slug", "listening-dictation-001").eq("exercise_type", "dictation").single();
    if (seedExerciseError) throw seedExerciseError;
    await admin.from("enrollments").insert({ user_id: ids.student, course_id: seedExercise.course_id, status: "active" });
    const { data: seedItems, error: seedItemsError } = await admin.from("exercise_items").select("position, media_segment_id").eq("exercise_id", seedExercise.id).in("position", [2, 3]).order("position");
    if (seedItemsError || seedItems?.length !== 2 || seedItems.some(item => !item.media_segment_id)) throw seedItemsError ?? new Error("Seed segments unavailable");
    const { data: seedSegments, error: seedSegmentsError } = await admin.from("media_segments").select("id, start_ms, end_ms").eq("media_asset_id", asset.id).in("id", seedItems.map(item => item.media_segment_id!));
    if (seedSegmentsError || seedSegments?.length !== 2) throw seedSegmentsError ?? new Error("Seed segments do not reference the expected audio");
    const segments = seedItems.map(item => seedSegments.find(segment => segment.id === item.media_segment_id)!);
    if (segments[0].start_ms <= 0) throw new Error("Expected a non-zero seed segment start");
    firstSegment = { start: segments[0].start_ms / 1000, end: segments[0].end_ms / 1000 };
    const key = `courses/b1-preliminary/LISTENING/e2e-dictation-${stamp}/audio/${randomUUID()}.wav`;
    ids.asset = randomUUID();
    const { error: pendingError } = await admin.from("media_assets").insert({ id: ids.asset, object_key: key, created_by: ids.student, mime_type: "audio/wav", upload_state: "pending" });
    if (pendingError) throw pendingError;
    const bucket = getR2BucketName();
    await getR2Client().send(new CopyObjectCommand({ Bucket: bucket, Key: key, CopySource: `${bucket}/${SEED_KEY}` }));
    const { error: readyError } = await admin.from("media_assets").update({ upload_state: "ready", duration_ms: asset.duration_ms }).eq("id", ids.asset);
    if (readyError) throw readyError;
    const { data: exercise, error: exerciseError } = await admin.from("exercises").insert({ course_id: seedExercise.course_id, skill_id: seedSkill.id, created_by: ids.student, source_provider: "original", permission_status: "owned", slug: `e2e-dictation-${stamp}`, title: "E2E dictation exercise", exercise_type: "dictation", is_published: false }).select("id").single();
    if (exerciseError) throw exerciseError;
    ids.exercise = exercise.id;
    // Record each ID immediately so teardown can recover even from partial setup.
    for (let i = 0; i < 2; i++) {
      const { data: segment, error: segmentError } = await admin.from("media_segments").insert({ media_asset_id: ids.asset, start_ms: segments[i].start_ms, end_ms: segments[i].end_ms, position: i + 1 }).select("id").single();
      if (segmentError) throw segmentError;
      const { data: item, error: itemError } = await admin.from("exercise_items").insert({ exercise_id: ids.exercise, position: i + 1, content: {}, media_segment_id: segment.id }).select("id").single();
      if (itemError) throw itemError;
      ids.items.push(item.id);
      const { error: keyError } = await admin.from("answer_keys").insert({ exercise_item_id: item.id, answer: { transcript: transcript[i] }, scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true } });
      if (keyError) throw keyError;
    }
    const publication = await admin.from("exercises").update({is_published: true}).eq("id", ids.exercise);
    if (publication.error) throw publication.error;
  });

  test.afterAll(async () => {
    const admin = getSupabaseAdminClient();
    // No unfiltered deletes, even if setup failed. Stop on errors rather than losing ownership.
    if (ids.student) {
      const { error } = await admin.from("attempts").delete().eq("user_id", ids.student);
      if (error) throw error;
    }
    if (ids.student) {
      const { error } = await admin.from("exercises").delete().eq("created_by", ids.student);
      if (error) throw error;
    }
    if (ids.student) {
      const { data: assets, error } = await admin.from("media_assets").select("id, object_key").eq("created_by", ids.student);
      if (error) throw error;
      for (const asset of assets) {
        await deleteObject(asset.object_key);
        const { error: deleteError } = await admin.from("media_assets").delete().eq("id", asset.id).eq("created_by", ids.student);
        if (deleteError) throw deleteError;
      }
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
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByLabel("Your answer for item 1")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `.tmp/qa/academy-practice-${width}.png`, fullPage: true });
    }
    const audio = page.locator("audio").first();
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => ({ duration: a.duration, error: a.error?.code ?? null })), { timeout: 30_000 }).toMatchObject({ error: null, duration: expect.any(Number) });
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.duration), { timeout: 30_000 }).toBeGreaterThan(0);
    await audio.evaluate((a: HTMLAudioElement) => {
      const times: number[] = [];
      Object.assign(a, { observedTimes: times });
      a.addEventListener("timeupdate", () => times.push(a.currentTime));
    });
    await page.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement, start) => !a.paused && a.currentTime >= start, firstSegment.start), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement, start) => a.paused && Math.abs(a.currentTime - start) < 0.15, firstSegment.start), { timeout: 10_000 }).toBe(true);
    const observed = await audio.evaluate((a: HTMLAudioElement) => (a as HTMLAudioElement & { observedTimes: number[] }).observedTimes);
    expect(Math.max(...observed)).toBeGreaterThanOrEqual(firstSegment.end - 0.4);
    expect(Math.max(...observed)).toBeLessThanOrEqual(firstSegment.end + 0.4);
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
  test("failed initial media request can retry from the segment start", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    let aborted = 0;
    await page.route("**/*", async route => {
      if (route.request().resourceType() === "media" && aborted++ === 0) await route.abort("failed");
      else await route.continue();
    });
    await openExercise(page);
    const audio = page.locator("audio").first();
    const alert = dictationItem(page, 1).getByRole("alert");
    // Confirm the aborted request really failed this player, not the other item.
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.error?.code ?? null)).toBe(4);
    await expect(alert).toContainText("Could not load", { timeout: 30_000 });
    await expect(alert).toBeVisible();
    expect(firstSegment.start).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement, start) => !a.paused && a.currentTime >= start, firstSegment.start), { timeout: 30_000 }).toBe(true);
    await expect(alert).toHaveCount(0);
  });

  test("switching items stops the first player and Stop pauses the second", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page); await openExercise(page);
    const first = page.locator("audio").nth(0), second = page.locator("audio").nth(1);
    await page.getByRole("button", { name: "Play", exact: true }).nth(0).click();
    await expect.poll(() => first.evaluate((a: HTMLAudioElement) => !a.paused), { timeout: 30_000 }).toBe(true);
    await page.getByRole("button", { name: "Play", exact: true }).last().click();
    await expect.poll(() => second.evaluate((a: HTMLAudioElement) => !a.paused), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => first.evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
    await page.getByRole("button", { name: "Stop", exact: true }).last().click();
    await expect.poll(() => second.evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  });

  test("Stop cancels playback waiting for metadata", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    const gate = barrier(); let held = 0;
    await page.route("**/*", async route => {
      if (route.request().resourceType() === "media") { held++; await gate.wait; await route.continue().catch(() => {}); }
      else await route.continue();
    });
    try {
      const response = await page.goto(`/learn/exercises/${ids.exercise}`, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      const audio = page.locator("audio").first();
      await expect(audio).toBeAttached({ timeout: 30_000 });
      await expect.poll(() => held, { timeout: 30_000 }).toBeGreaterThan(0);
      await audio.evaluate((a: HTMLAudioElement) => { Object.assign(a, { playEvents: 0 }); a.addEventListener("play", () => { (a as HTMLAudioElement & { playEvents: number }).playEvents++; }); });
      await page.getByRole("button", { name: "Play", exact: true }).first().click();
      await page.getByRole("button", { name: "Stop", exact: true }).first().click();
      gate.release();
      await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.readyState), { timeout: 30_000 }).toBeGreaterThan(0);
      expect(await audio.evaluate((a: HTMLAudioElement) => ({ paused: a.paused, plays: (a as HTMLAudioElement & { playEvents: number }).playEvents }))).toEqual({ paused: true, plays: 0 });
    } finally { gate.release(); }
  });

  test("expired URL renews, and unavailable asset error remains visible", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page); await openExercise(page); await expireClientUrl(page);
    let requests = 0;
    await interceptActions(page, async route => { requests++; await route.continue(); });
    const audio = page.locator("audio").first();
    await page.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect.poll(() => requests, { timeout: 30_000 }).toBe(1);
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => !a.paused), { timeout: 30_000 }).toBe(true);
    await page.getByRole("button", { name: "Stop", exact: true }).first().click();
    const admin = getSupabaseAdminClient();
    const { error } = await admin.from("media_assets").update({ upload_state: "pending" }).eq("id", ids.asset);
    if (error) throw error;
    try {
      await page.getByRole("button", { name: "Play", exact: true }).last().click();
      await expect.poll(() => requests, { timeout: 30_000 }).toBe(2);
      const alert = dictationItem(page, 2).getByRole("alert");
      await expect(alert).toContainText(/not available|temporarily unavailable/i, { timeout: 30_000 });
      await expect(alert).toBeVisible();
    } finally {
      const { error: restoreError } = await admin.from("media_assets").update({ upload_state: "ready" }).eq("id", ids.asset);
      if (restoreError) throw restoreError;
    }
  });

  test("renewal action signing failure keeps its error visible", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page); await openExercise(page); await expireClientUrl(page);
    let intercepted = false;
    await interceptActions(page, async route => {
      // Preserve Next's real Flight framing; replace only the action result to model a
      // signing failure after the real action returned. Fail loudly if the protocol changes.
      const response = await route.fetch();
      const body = await response.text();
      expect(body).toContain('"ok":true');
      intercepted = true;
      await route.fulfill({ response, body: body.replace('"ok":true', '"ok":false,"error":"Controlled signing failure"') });
    });
    await page.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect.poll(() => intercepted, { timeout: 30_000 }).toBe(true);
    const alert = dictationItem(page, 1).getByRole("alert");
    await expect(alert).toHaveText("Controlled signing failure", { timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Play", exact: true }).first()).toBeEnabled();
    await expect(alert).toHaveText("Controlled signing failure");
    expect(await page.locator("audio").first().evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  });

  test("Stop cancels pending renewal without late playback", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page); await openExercise(page); await expireClientUrl(page);
    const gate = barrier(); let held = false;
    await interceptActions(page, async route => {
      // Buffer the real action result so releasing the gate delivers a complete response.
      const response = await route.fetch({ timeout: 30_000, maxRedirects: 0 });
      expect(response.status()).toBe(200);
      const body = await response.text();
      expect(body.includes('"ok":true')).toBe(true);
      held = true;
      await gate.wait;
      await route.fulfill({ response, body });
    });
    try {
      const audio = page.locator("audio").first();
      await audio.evaluate((a: HTMLAudioElement) => {
        const realPlay = a.play.bind(a);
        const tracked = a as HTMLAudioElement & { playCalls: number };
        tracked.playCalls = 0;
        a.play = () => { tracked.playCalls++; return realPlay(); };
      });
      await page.getByRole("button", { name: "Play", exact: true }).first().click();
      await expect.poll(() => held, { timeout: 30_000 }).toBe(true);
      await page.getByRole("button", { name: "Stop", exact: true }).first().click();
      await page.evaluate(() => performance.clearResourceTimings());
      const delivered = page.waitForResponse(r => r.request().method() === "POST" && !!r.request().headers()["next-action"], { timeout: 30_000 });
      gate.release();
      const response = await delivered;
      expect(response.status()).toBe(200);
      await page.waitForFunction(url => performance.getEntriesByName(url, "resource").some(entry => {
        const resource = entry as PerformanceResourceTiming;
        return resource.initiatorType === "fetch" && resource.responseEnd > 0;
      }), response.url(), { timeout: 30_000 });
      // Let the Flight response be processed and keep observing beyond one frame.
      await page.evaluate(async () => { await new Promise(resolve => setTimeout(resolve, 600)); await new Promise(requestAnimationFrame); });
      expect(await audio.evaluate((a: HTMLAudioElement) => ({ paused: a.paused, calls: (a as HTMLAudioElement & { playCalls: number }).playCalls }))).toEqual({ paused: true, calls: 0 });
    } finally { gate.release(); }
  });

  test("Stop cancels while the real audio play promise is pending", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page); await openExercise(page);
    const audio = page.locator("audio").first();
    await audio.evaluate((a: HTMLAudioElement) => {
      const tracked = a as HTMLAudioElement & { playCalls: number; nativeSettled: boolean; releasePlay: () => void };
      tracked.playCalls = 0;
      tracked.nativeSettled = false;
      const realPlay = a.play.bind(a);
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      tracked.releasePlay = release;
      // The browser really starts the element; only delivery of play()'s fulfillment is delayed.
      a.play = async () => { tracked.playCalls++; await realPlay(); tracked.nativeSettled = true; await held; };
    });
    try {
      await page.getByRole("button", { name: "Play", exact: true }).first().click();
      await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => (a as HTMLAudioElement & { nativeSettled: boolean }).nativeSettled), { timeout: 30_000 }).toBe(true);
      expect(await audio.evaluate((a: HTMLAudioElement) => a.paused)).toBe(false);
      await page.getByRole("button", { name: "Stop", exact: true }).first().click();
      await audio.evaluate((a: HTMLAudioElement) => (a as HTMLAudioElement & { releasePlay: () => void }).releasePlay());
      await page.evaluate(async () => { await new Promise(resolve => setTimeout(resolve, 600)); await new Promise(requestAnimationFrame); });
      await expect(page.getByRole("button", { name: "Play", exact: true }).first()).toBeEnabled();
      await expect(page.getByRole("button", { name: "Replay", exact: true })).toHaveCount(0);
      expect(await audio.evaluate((a: HTMLAudioElement) => ({ paused: a.paused, calls: (a as HTMLAudioElement & { playCalls: number }).playCalls }))).toEqual({ paused: true, calls: 1 });
    } finally {
      await audio.evaluate((a: HTMLAudioElement) => (a as HTMLAudioElement & { releasePlay: () => void }).releasePlay());
    }
  });

  test("client navigation unmounts a player waiting for renewal without late play", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page); await openExercise(page); await expireClientUrl(page);
    const gate = barrier(); let held = false;
    await page.locator("audio").first().evaluate((a: HTMLAudioElement) => {
      const tracked = a as HTMLAudioElement & { playCalls: number };
      tracked.playCalls = 0;
      const realPlay = a.play.bind(a);
      a.play = () => { tracked.playCalls++; return realPlay(); };
      Object.assign(window, { detachedDictationAudio: tracked });
    });
    await interceptActions(page, async route => { held = true; await gate.wait; await route.continue().catch(() => {}); });
    try {
      await page.getByRole("button", { name: "Play", exact: true }).first().click();
      await expect.poll(() => held, { timeout: 30_000 }).toBe(true);
      // Next exposes its real App Router for debugging in the configured dev server.
      // The retained audio reference also proves this is the same document, not a reload.
      await page.evaluate(() => {
        const next = (window as unknown as { next?: { router?: { push: (url: string) => void } } }).next;
        if (!next?.router) throw new Error("Next dev App Router unavailable for client navigation");
        next.router.push("/dashboard");
      });
      await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("audio")).toHaveCount(0);
      const response = page.waitForResponse(r => r.request().method() === "POST" && !!r.request().headers()["next-action"]);
      gate.release(); await (await response).finished();
      const state = await page.evaluate(async () => {
        await new Promise(resolve => setTimeout(resolve, 600));
        await new Promise(requestAnimationFrame);
        const a = (window as unknown as { detachedDictationAudio: HTMLAudioElement & { playCalls: number } }).detachedDictationAudio;
        return { connected: a.isConnected, paused: a.paused, calls: a.playCalls };
      });
      expect(state).toEqual({ connected: false, paused: true, calls: 0 });
    } finally { gate.release(); }
  });

});
