import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { MAX_UPLOAD_BYTES } from "@/lib/media/limits";
import { deleteObject } from "@/lib/media/storage";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * The audio pipeline, end to end, against the **real** R2 bucket.
 *
 * This is the only suite in the project that performs a genuine presigned `PUT` from a browser to
 * Cloudflare and then plays the object back. That is deliberate: a mock would pass while both of the
 * two risks that matter most here were broken, because neither is a bug in our code. They are a
 * browser refusing a request and a bucket refusing a signature. `specs/r2-audio-access.md` §12.1
 * probed the signature binding from a script, which can see an HTTP 403 but cannot see a CORS
 * refusal at all — only a browser can.
 *
 * **The assertion that matters.** `a student can play audio attached to a published exercise` does not
 * assert that the `<audio>` element is visible. It polls `document.querySelector("audio").duration`
 * until it is greater than zero, and that is the only assertion in the phase that proves bytes left
 * R2, crossed the network, and reached a decoder. An `<audio>` element renders perfectly happily when
 * its source cannot be fetched: it shows a play button, reports `duration === NaN`, and fires an
 * `error` event nobody is watching. So the failure this suite exists to catch — a URL the browser
 * cannot fetch — is *invisible* to a visibility assertion, and a suite that asserted visibility
 * would go green on a completely broken bucket.
 *
 * **What CORS does and does not prove here.** The GET that `<audio>` performs is deliberately *not*
 * made a CORS request: the element carries no `crossorigin` attribute (see the note in
 * `src/app/(protected)/media/play/[mediaAssetId]/page.tsx`), so the browser fetches it in no-CORS
 * mode and playback does not depend on a bucket setting nobody in this repository can read
 * (`GetBucketCors` answers 403 with the current token, spec §10). So `duration > 0` does **not** by
 * itself prove CORS is configured; it proves the fetch worked. CORS is proven by the *upload*,
 * because `Content-Type: audio/mpeg` is not a CORS-safelisted request-header value, so the PUT is
 * preceded by a preflight that the bucket's `AllowedHeaders` has to allow. The upload test therefore
 * fails, loudly and for its own reason, when CORS is missing — and `duration > 0` then never gets a
 * chance to run. The two assertions cover the two different halves; neither covers the other.
 *
 * **Gated, because it writes.** `E2E_MEDIA=1` is required. Without it every test in the file is
 * skipped, so `pnpm test:e2e` stays green in CI, which holds placeholder credentials and could not
 * possibly reach a real bucket. The tests provision throwaway auth accounts, insert catalog rows,
 * and PUT real objects into the real bucket; they are not safe to run anywhere by accident.
 *
 * **Cleanup is in the file, not on an operator.** `afterAll` removes every object it created before
 * it removes any row that names one, and `pnpm test:e2e:cleanup:media` is the backstop for a run
 * that was killed. Objects before rows is the load-bearing ordering: a row is deleted only once its
 * object is gone, because an object with no row naming it is unreachable forever, while a row whose
 * object delete failed still names both its key and its creator and the next run finds it.
 */

const RUN = process.env.E2E_MEDIA === "1";

/**
 * Every address this file creates starts with this prefix.
 *
 * The same value `pnpm test:e2e:cleanup` and `pnpm test:e2e:cleanup:media` select on. It is read
 * here rather than hard-coded so a project can narrow it, and both cleanup scripts now **refuse** a
 * prefix that is empty or shorter than four characters — `"anything".startsWith("")` is true for
 * every account in the project, so an `E2E_EMAIL_PREFIX=` in an env file would otherwise select every
 * user, every `media_assets` row and every exercise, and delete real audio from a private bucket
 * where no client can read `object_key` back. Do not "helpfully" pass an empty one here: the suites
 * would provision addresses nothing can then find to clean up.
 */
const EMAIL_PREFIX = process.env.E2E_EMAIL_PREFIX ?? "e2e-";

const PASSWORD = "e2e-password-1";

/** The audio file used when `E2E_SAMPLE_AUDIO` is unset. Gitignored; see `local-assets/README.md`. */
const DEFAULT_SAMPLE_AUDIO = "local-assets/audio/sample.mp3";

type Role = "student" | "teacher" | "admin";

/**
 * The rows `beforeAll` writes, all deleted in `afterAll`.
 *
 * Module scope rather than a fixture object because the upload test has to hand its two media asset
 * ids to the two playback tests that follow it, and a serial `describe` in one worker is what makes
 * that ordering guaranteed rather than hoped for.
 */
const ids = {
  course: "",
  skill: "",
  publishedExercise: "",
  draftExercise: "",
  publishedItem: "",
  draftItem: "",
  teacher: "",
  student: "",
};

let teacherEmail = "";
let studentEmail = "";

/** Written by the upload test, read by the two playback tests. A UUID, parsed out of `audio-status`. */
let publishedAssetId = "";
let draftAssetId = "";

/** The draft exercise's slug, needed because the upload form must be told which exercise to file under. */
let draftExerciseSlug = "";

/**
 * This run's course slug and skill code, which the upload form is pointed at explicitly.
 *
 * Not cosmetic. `fullyParallel: true` in `playwright.config.ts` spreads tests across workers, so this
 * file's `test.beforeAll` runs once **per worker** and each worker builds its own throwaway catalog —
 * and `test.afterAll` in the worker that finishes first deletes that worker's rows. Leaving the upload
 * form on its default cascade made the first run fail for exactly that reason: worker A's page
 * defaulted to whichever fixture course sorted first, worker B's suite finished in three seconds and
 * removed its skill, and worker A's upload then failed with "The skill code does not match any skill".
 * A correct pipeline reported a fixture bug. Selecting this worker's own course and skill makes the
 * upload depend on nothing but the rows this worker created.
 */
let fixtureCourseSlug = "";
let fixtureSkillCode = "";

/**
 * The file both upload tests PUT, resolved once in `beforeAll`.
 *
 * A real MP3 when one is available and a synthesised WAV otherwise, because the phase says so
 * (spec §12.2) and because the alternative — skipping the suite when no file exists — would mean the
 * one assertion that proves the pipeline works is the one that gets skipped.
 */
let sample: { name: string; mimeType: string; buffer: Buffer } | null = null;

/** A unique address, so repeated runs never collide on the `(skill_id, slug)` unique constraint. */
function uniqueEmail(label: string): string {
  return `${EMAIL_PREFIX}media-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Creates a confirmed user and returns both its id and its address; mirrors `scripts/seed.ts`. */
async function provision(label: string, role: Role = "student") {
  const admin = getSupabaseAdminClient();
  const email = uniqueEmail(label);

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("no user returned");

  if (role !== "student") {
    const { error: promoteError } = await admin
      .from("profiles")
      .update({ role })
      .eq("id", data.user.id);
    if (promoteError) throw promoteError;
  }

  return { id: data.user.id, email };
}

/** The real sign-in flow through the real form, exactly as `auth.spec.ts` does it. */
async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/**
 * Points the upload form's cascade at this worker's own course and skill.
 *
 * Two `selectOption` calls and nothing more. The course dropdown decides which skills exist, and
 * choosing the skill re-derives the exercise list through the same `firstUploadableSelection` the
 * initialiser uses — so the exercise dropdown comes back holding this fixture's two exercises with
 * the published one already selected, and `audio-exercise` never has to be touched. That matters:
 * that control is a `<p>` rather than a `<select>` whenever the chosen skill has no exercises, so a
 * test that selected against it blindly would be asserting about a different exercise's data.
 */
async function pointAtFixture(page: Page) {
  await page.getByTestId("audio-course").selectOption(fixtureCourseSlug);
  await page.getByTestId("audio-skill").selectOption(fixtureSkillCode);
}

/**
 * The audio file, as the three things `setInputFiles` needs.
 *
 * The MIME type is set explicitly rather than left to the browser's extension sniffing, because the
 * presigned URL's signature is computed over the literal `Content-Type` string the client is told to
 * send (spec §7). A file whose sniffed type came out as `audio/mp3` where the server validated
 * `audio/mpeg` — both are on the allowlist precisely because browsers disagree — would fail the
 * signature check with a bare 403 and a failure that reads like a bucket problem. Setting it here
 * keeps the value the test signs equal to the value the browser sends, and lets the same helper
 * handle both the MP3 and the WAV case.
 */
function resolveSampleAudio(): { name: string; mimeType: string; buffer: Buffer } {
  const path = process.env.E2E_SAMPLE_AUDIO ?? DEFAULT_SAMPLE_AUDIO;

  try {
    const buffer = readFileSync(path);

    if (/\.wav$/i.test(path)) {
      return { name: "sample.wav", mimeType: "audio/wav", buffer };
    }
    return { name: "sample.mp3", mimeType: "audio/mpeg", buffer };
  } catch {
    // Fall through to the synthesised WAV, naming the file that is missing. A silent fallback would
    // report a green suite that never touched the MP3 byte path, which is the thing the fallback
    // exists to avoid pretending about.
    console.log(
      `[media e2e] No sample audio at ${path} (set E2E_SAMPLE_AUDIO or add the file). ` +
        "Uploading a synthesised WAV instead, so the upload and playback paths are still covered " +
        "but the MP3 byte path is not.",
    );

    return { name: "sample.wav", mimeType: "audio/wav", buffer: synthesiseWav() };
  }
}

/**
 * Half a second of 440 Hz, 16-bit mono PCM at 8 kHz — a real RIFF/WAVE container, not a stub.
 *
 * Assembled byte by byte rather than shipped as a base64 fixture for the reason
 * `AGENTS.md` §3 gives: audio does not enter this repository, and a synthesised tone is the one
 * "audio file" that costs nothing to generate at run time. The numbers are all named so the header
 * is readable: 44 bytes of header, then `sampleRate * seconds` 16-bit frames.
 */
function synthesiseWav(): Buffer {
  const sampleRate = 8_000;
  const frames = sampleRate / 2;
  const dataBytes = frames * 2;

  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4); // everything after this field
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16); // PCM format chunk size
  buffer.writeUInt16LE(1, 20); // 1 = uncompressed PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate = rate * channels * bytes per sample
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);

  for (let frame = 0; frame < frames; frame += 1) {
    // Amplitude 8,000 of 32,767: audible to a decoder, and far from a full-scale square wave that
    // some decoders normalise aggressively.
    const value = Math.round(Math.sin((2 * Math.PI * 440 * frame) / sampleRate) * 8_000);
    buffer.writeInt16LE(value, 44 + frame * 2);
  }

  return buffer;
}

/**
 * Uploads the sample and returns the media asset id the page reports.
 *
 * Touches no dropdown at all: the caller has already pointed the cascade where it wants it, and the
 * exercise it lands on is whatever that cascade selects. That is deliberate rather than incidental —
 * `audio-exercise` is a `<select>` only while the chosen skill has at least one exercise, and when it
 * does not `upload-form.tsx` renders a `<p>` carrying the same `data-testid`, so a helper that
 * selected against it blindly would be asserting about whatever exercise happened to be there.
 */
async function uploadSample(page: Page): Promise<string> {
  const status = page.getByTestId("audio-status");

  await page.getByTestId("audio-file").setInputFiles({
    name: sample!.name,
    mimeType: sample!.mimeType,
    buffer: sample!.buffer,
  });
  await page.getByTestId("audio-submit").click();

  // Read the id out of the rendered sentence rather than out of any internal state: the id is the
  // durable half of an upload's answer, and if the page stopped showing it there would be nothing for
  // a teacher to paste into the attach form below.
  await expect(status).toContainText(/Media asset [0-9a-f-]{36} recorded\./, SERVER_ROUND_TRIP);
  const text = (await status.textContent()) ?? "";
  const match = /Media asset ([0-9a-f-]{36}) recorded\./.exec(text);
  if (!match) throw new Error(`Could not read a media asset id out of: ${text}`);

  return match[1];
}

/** Attaches an asset to one item through the attach form and returns the segment id. */
async function attachToItem(page: Page, mediaAssetId: string, exerciseItemId: string): Promise<string> {
  await page.getByTestId("attach-asset").fill(mediaAssetId);
  await page.getByTestId("attach-item").selectOption(exerciseItemId);
  // Both bounds left blank on purpose: the form omits them, and the action defaults `endMs` to the
  // duration the browser measured. Supplying a bound here would hide the fact that the measured
  // duration actually round-tripped into `media_assets.duration_ms` — without it, an upload whose
  // duration never landed fails the attach with "both startMs and endMs are required", which is the
  // clearest possible signal that something upstream did not work.
  await page.getByTestId("attach-submit").click();

  const status = page.getByTestId("attach-status");
  await expect(status).toContainText(/Media segment [0-9a-f-]{36} attached\./, SERVER_ROUND_TRIP);
  const text = (await status.textContent()) ?? "";
  const match = /Media segment ([0-9a-f-]{36}) attached\./.exec(text);
  if (!match) throw new Error(`Could not read a segment id out of: ${text}`);

  return match[1];
}

/**
 * The player's own reading of how long the recording is, straight from the media element.
 *
 * Returned raw on purpose, including the two values that mean "not playable": `NaN` before metadata
 * has loaded (and forever, if the fetch failed) and `Infinity` for a stream whose length the browser
 * cannot determine. Normalising either to a placeholder would hide the difference between "has not
 * loaded yet" and "will never load", which is precisely the difference a poll has to keep making.
 */
function readDuration(page: Page): Promise<number> {
  return page.evaluate(() => {
    const audio = document.querySelector("audio");
    return audio === null ? Number.NaN : audio.duration;
  });
}

/**
 * Twenty seconds of polling for `duration > 0`, because the metadata fetch is a real cross-origin
 * request to a bucket on another continent and the first one of the day pays DNS, TLS and R2's own
 * cold start. `NaN > 0` is false, so the matcher rejects every unsettled reading and the poll keeps
 * going until the number means something.
 */
const DURATION_POLL = { timeout: 20_000, intervals: [250, 500, 1_000] };

/**
 * Thirty seconds for any assertion that waits on a Server Action.
 *
 * Every one of them crosses three boundaries: the browser, a dev server that compiles the route on
 * first request, a Supabase round trip and an R2 signature. The five-second default is enough once
 * all of that is warm and not enough the first time, and the failure that produces is the worst kind
 * — a timeout on an assertion about a feature that works. Passed explicitly per assertion rather
 * than raised globally in `playwright.config.ts`, because the auth suite has no reason to wait this
 * long for anything.
 */
const SERVER_ROUND_TRIP = { timeout: 30_000 };

test.beforeAll(async () => {
  if (!RUN) return;

  const admin = getSupabaseAdminClient();

  sample = resolveSampleAudio();

  const teacher = await provision("teacher", "teacher");
  const student = await provision("student");
  ids.teacher = teacher.id;
  ids.student = student.id;
  teacherEmail = teacher.email;
  studentEmail = student.email;

  // A course and a skill of this run's own, rather than rows under the seeded course.
  //
  // Two reasons, and the second is the load-bearing one. First, a fixture that borrows `b1-preliminary`
  // leaves catalog rows behind in a real course when a run is killed, where they read as content
  // rather than as debris. Second — and this is what makes the upload form's default deterministic —
  // `firstUploadableSelection` walks courses by slug and, inside one, skills by `code`, stopping at
  // the first skill that has an exercise. This slug sorts before `b1-preliminary` so the walk reaches
  // the fixture first no matter what Phase 03 seeds into the real course, and within the fixture
  // course this run's skill is the only one, so the cascade always lands on a populated `<select>` and
  // `audio-exercise` is never the `<p>` branch the form falls back to.
  //
  // Nothing here is published at the course level, and that is not an oversight: course publication
  // gates student visibility of the catalog, and the student in this suite never reads the catalog —
  // the media policy in spec §8.1 asks only about `exercises.is_published`, which is set per
  // exercise below.
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

  fixtureCourseSlug = `a-e2e-media-${stamp}`;
  fixtureSkillCode = `E2E-MEDIA-${stamp}`;

  const { data: course, error: courseError } = await admin
    .from("courses")
    .insert({ slug: fixtureCourseSlug, name: "E2E media fixture course" })
    .select("id")
    .single();
  if (courseError) throw courseError;
  ids.course = course.id;

  // `E2E-MEDIA-…` is a safe key segment (`buildMediaObjectKey` allows letters, digits, dots,
  // underscores and dashes), so the skill's own code can go straight into an object key.
  const { data: skill, error: skillError } = await admin
    .from("skills")
    .insert({ code: fixtureSkillCode, name: "E2E media fixture skill" })
    .select("id")
    .single();
  if (skillError) throw skillError;
  ids.skill = skill.id;

  // Without this link `resolveUploadTarget` refuses with "That skill is not part of that course", and
  // it is the only thing proving the skill belongs to the course the object key is built from:
  // `exercises` has no `course_id`.
  const { error: linkError } = await admin
    .from("course_skills")
    .insert({ course_id: ids.course, skill_id: ids.skill });
  if (linkError) throw linkError;

  // Publication is the only difference between these two, and the draft half is what the playback
  // denial test is made of: an assertion that a draft is refused is only meaningful next to a
  // published exercise that is not.
  //
  // The `a-`/`b-` slugs are load-bearing rather than decorative. `readUploadCatalog` orders exercises
  // by slug and `firstUploadableSelection` picks `exercises[0]` as its default, so "draft" before
  // "published" would make the form's default file the *first* recording under the draft exercise
  // while the test attaches it to the published item. Both would still work — visibility follows the
  // item, not the object key — but a fixture whose key names the opposite exercise to its segment is
  // one a reader would have to reason about before they could trust it.
  const { data: exercises, error: exerciseError } = await admin
    .from("exercises")
    .insert([
      {
        skill_id: ids.skill,
        slug: `e2e-media-a-published-${stamp}`,
        title: "E2E media fixture (published)",
        exercise_type: "dictation",
        is_published: true,
      },
      {
        skill_id: ids.skill,
        slug: `e2e-media-b-draft-${stamp}`,
        title: "E2E media fixture (draft)",
        exercise_type: "dictation",
        is_published: false,
      },
    ])
    .select("id, slug, is_published");
  if (exerciseError) throw exerciseError;

  // Matched back by `is_published` rather than by position in the returned array, so which row is
  // which is a fact about the data rather than about the order two objects were written in.
  const published = exercises.find((row) => row.is_published);
  const draft = exercises.find((row) => !row.is_published);
  if (!published?.slug || !draft?.slug) throw new Error("The fixture exercises were not created.");
  ids.publishedExercise = published.id;
  ids.draftExercise = draft.id;
  draftExerciseSlug = draft.slug;

  const { data: items, error: itemError } = await admin
    .from("exercise_items")
    .insert([
      { exercise_id: ids.publishedExercise, position: 1, content: { text: "published item" } },
      { exercise_id: ids.draftExercise, position: 1, content: { text: "draft item" } },
    ])
    .select("id, exercise_id");
  if (itemError) throw itemError;

  ids.publishedItem = items.find((row) => row.exercise_id === ids.publishedExercise)?.id ?? "";
  ids.draftItem = items.find((row) => row.exercise_id === ids.draftExercise)?.id ?? "";
  if (ids.publishedItem === "" || ids.draftItem === "") {
    throw new Error("The fixture exercise items were not created.");
  }
});

test.afterAll(async () => {
  if (!RUN) return;

  const admin = getSupabaseAdminClient();

  // Every object first, and each row only after its own object is gone — see the header. `object_key`
  // is unreadable by `authenticated` by design, so this read has to be through the service role, and
  // DELETE in S3 is idempotent, so an asset whose object never arrived still deletes cleanly.
  const { data: assets } = await admin.from("media_assets").select("id, object_key");
  for (const asset of assets ?? []) {
    try {
      await deleteObject(asset.object_key);
    } catch (error) {
      console.warn(
        `[media e2e] Could not delete object for media asset ${asset.id}: ` +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }

  // Assets before exercises: `media_segments` cascade from the asset, and
  // `exercise_items.media_segment_id` is ON DELETE SET NULL, so neither root blocks the other.
  // `exercises.skill_id` is ON DELETE RESTRICT, which is why the skill is last of the three.
  await admin.from("media_assets").delete().eq("created_by", ids.teacher);
  await admin.from("exercises").delete().eq("skill_id", ids.skill);
  await admin.from("skills").delete().eq("id", ids.skill);
  // `course_skills` cascades from both parents, so deleting the course is enough for the link.
  await admin.from("courses").delete().eq("id", ids.course);

  // Users last, for a reason the schema creates: `media_assets.created_by` is ON DELETE SET NULL, so
  // deleting an auth user first would leave every row this run wrote indistinguishable from a real
  // teacher's, and `pnpm test:e2e:cleanup:media` would no longer be able to find them.
  for (const id of [ids.teacher, ids.student]) {
    if (id) await admin.auth.admin.deleteUser(id);
  }
});

test.describe("audio upload, attach and playback", () => {
  test.skip(!RUN, "Set E2E_MEDIA=1 to run the audio suite against a real R2 bucket");

  // Serial because the tests form one chain: the upload test is the only thing that creates the two
  // media asset ids the two playback tests need. `fullyParallel: true` in `playwright.config.ts`
  // spreads tests across workers, so without this the playback tests could start before the ids
  // existed and would report a failure about an undefined id rather than about playback.
  test.describe.configure({ mode: "serial" });

  // Two presigned PUTs, two finalize HEADs and four Server Action round trips, on a dev server that
  // compiles each route on its first request. `test.slow()` is deliberately not used here: it raises
  // the *test* timeout but leaves the web-first assertion timeout — the limit that actually bit — at
  // five seconds, which is how this test failed the first time it ran, on a working pipeline. So the
  // test timeout is set outright and every assertion that waits on the server names its own.
  test("a teacher uploads audio and attaches it to an item", async ({ page }) => {
    test.setTimeout(180_000);

    await signIn(page, teacherEmail);
    await page.goto("/teacher/audio");

    // The default cascade lands on an exercise, which is the fixture's job and the property
    // `firstUploadableSelection` exists to guarantee. Asserted rather than relied on silently: this
    // is the check that turns "the form rendered a `<p>` because the chosen skill is empty" into a
    // named failure, instead of a selectOption error 200 ms later.
    await expect(page.getByTestId("audio-exercise")).toHaveJSProperty("tagName", "SELECT");

    // Then pointed at *this worker's* fixture, for the reason on `fixtureCourseSlug`: with two workers
    // each holding its own catalog rows, the default can resolve to the other worker's, whose teardown
    // then removes it.
    await pointAtFixture(page);

    publishedAssetId = await uploadSample(page);

    // The upload form's own summary line proves the browser measured the file and that the server
    // accepted the result. Not asserted on its own, but it is what makes the attach below possible:
    // `attachAssetToItem` needs a known duration to default `endMs` to, and refuses without one.
    await expect(page.getByTestId("audio-status")).toContainText("recorded", SERVER_ROUND_TRIP);

    const publishedSegmentId = await attachToItem(page, publishedAssetId, ids.publishedItem);
    expect(publishedSegmentId).not.toBe("");

    // Reloaded between the two recordings, for a reason that is easy to get wrong: `attach-status`
    // survives a second submit, so without the reload the next `toContainText` would match the
    // *previous* segment id and the assertion would pass without the second attach ever happening.
    await page.reload();
    await pointAtFixture(page);

    // The same recording again, this time filed under the draft exercise and attached to the draft
    // item. A *separate* asset is the whole point: the media policy reaches an asset through
    // `exercise_items -> media_segments -> media_assets` with `exercises.is_published` in the
    // `exists`, so attaching the published asset to a draft item as well would make the very next
    // test pass for the wrong reason — the asset would still be visible through its published item.
    //
    // This is the one `selectOption` on `audio-exercise` in the file, and it is safe because the
    // cascade was just re-pointed at a skill that owns exercises, so the control is a `<select>` and
    // the option is one this fixture created.
    await page.getByTestId("audio-exercise").selectOption(draftExerciseSlug);
    draftAssetId = await uploadSample(page);
    const draftSegmentId = await attachToItem(page, draftAssetId, ids.draftItem);
    expect(draftSegmentId).not.toBe("");

    expect(draftAssetId).not.toBe(publishedAssetId);
  });

  test("a student can play audio attached to a published exercise", async ({ page }) => {
    await signIn(page, studentEmail);

    // A different student session from the teacher test's, deliberately: the cookie is what
    // `findVisibleAsset` runs the §8.1 policy under, so a session that had just been a teacher would
    // be admitted by `media_assets_select_staff` and the assertion below would prove nothing.
    await page.goto(`/media/play/${publishedAssetId}`);

    await expect(page.getByTestId("player")).toBeVisible({ timeout: SERVER_ROUND_TRIP.timeout });

    // The assertion the suite exists for. `document.querySelector("audio")`, not the testid: the
    // `player` testid could one day move to a wrapper, and this has to keep reading the media
    // element itself. `NaN` — which is what `duration` reports both before metadata loads and after a
    // failed fetch — is not greater than zero, so the poll waits for the number to become real.
    await expect.poll(() => readDuration(page), DURATION_POLL).toBeGreaterThan(0);

    // And the element did not merely survive the fetch with an error parked on it. `duration > 0`
    // implies this, and it is asserted anyway because the failure messages are completely different:
    // a duration that never settles says "no bytes", and `MEDIA_ELEMENT_ERR_SRC_NOT_SUPPORTED` says
    // "bytes arrived and could not be decoded", which points at the file rather than at the bucket.
    await expect
      .poll(() => page.evaluate(() => document.querySelector("audio")?.error?.code ?? null))
      .toBeNull();
  });

  test("a student cannot play audio attached to a draft exercise", async ({ page }) => {
    await signIn(page, studentEmail);
    await page.goto(`/media/play/${draftAssetId}`);

    await expect(page.getByTestId("player-error")).toHaveText("This recording is not available.", {
      timeout: SERVER_ROUND_TRIP.timeout,
    });
    await expect(page.getByTestId("player")).toHaveCount(0);
  });

  test("a student cannot reach the upload page", async ({ page }) => {
    await signIn(page, studentEmail);
    await page.goto("/teacher/audio");

    await expect(page).toHaveURL(/\/forbidden$/);
  });
});

test.describe("the upload guard", () => {
  test.skip(!RUN, "Set E2E_MEDIA=1 to run the audio suite against a real R2 bucket");

  // A cold dev server compiling `/teacher/audio` on this request, plus a 10 MB buffer crossing the
  // Playwright boundary. Nothing here touches R2, so the timeout is about the page, not the bucket,
  // and the timeout is set outright for the reason given on the other describe.
  test("an oversize file is rejected", async ({ page }) => {
    test.setTimeout(90_000);

    await signIn(page, teacherEmail);
    await page.goto("/teacher/audio");

    // One byte past the cap, derived from the same constant the server enforces rather than
    // restated, so the test cannot drift into passing against a limit that has moved.
    await page.getByTestId("audio-file").setInputFiles({
      name: "oversize.mp3",
      mimeType: "audio/mpeg",
      buffer: Buffer.alloc(MAX_UPLOAD_BYTES + 1),
    });
    await page.getByTestId("audio-submit").click();

    // Asserting the cap the teacher is told, because a rejection that does not say *why* is a
    // rejection they cannot act on (spec §9). The expected string is derived from the constant rather
    // than typed as "10", and only the number and its unit are asserted, so rewording the sentence
    // around them does not fail a suite that is about the limit rather than about the copy.
    const expectedMegabytes = MAX_UPLOAD_BYTES / (1024 * 1024);
    await expect(page.getByTestId("audio-error")).toContainText(`${expectedMegabytes} MB`, {
      timeout: SERVER_ROUND_TRIP.timeout,
    });

    // **What this proves, precisely.** The client-side size check in `upload-form.tsx` runs *before*
    // `requestUploadUrl`, so this test never reaches the server: it covers the guard a teacher meets
    // in a browser, and nothing in `actions.ts`. The signing-time oversize branch — where
    // `assertUploadSizeWithinLimit` refuses the declared `sizeBytes` — is unreachable through this
    // form by construction, and is covered by `src/lib/media/__tests__/actions.test.ts` instead. The
    // finalize-time check against the length R2 reports is likewise unreachable here, because no
    // object is ever PUT. Asserting the server branch here would require weakening the client's.
    await expect(page.getByTestId("audio-status")).toHaveCount(0);
  });
});
