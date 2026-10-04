"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { finalizeUpload, requestUploadUrl } from "@/lib/media/actions";
import { MAX_UPLOAD_BYTES } from "@/lib/media/limits";
import { ALLOWED_AUDIO_MIME_TYPES, isAllowedAudioMimeType } from "@/lib/media/mime";
import type { CatalogExercise, CatalogSkill, UploadCatalog } from "@/lib/media/register";

/**
 * Upload one recording for one exercise: sign, PUT, finalize.
 *
 * A Client Component because the flow is browser-shaped. The bytes must go from the teacher's
 * browser to the bucket and never through Next.js (spec §1), and only a `fetch` can do that. It
 * calls Server Actions and nothing else -- no client, no credential, no bucket name. The
 * presigned URL it receives is a bearer token that authorises exactly one PUT of the signed type,
 * which is the whole of what stands between this component and the bucket.
 *
 * The three failure modes below are commented at the line where they happen, because each is
 * invisible in the code and each produces a misleading message to the teacher when it goes wrong.
 */

/** What the teacher sees once the row is `ready`, and what they paste into the attach form. */
type Finished = { mediaAssetId: string; objectKey: string; durationMs: number | null };

export function UploadForm({ catalog }: { catalog: UploadCatalog }) {
  const [courseSlug, setCourseSlug] = useState(catalog.courses[0]?.slug ?? "");
  // Initialised from the first course and skill rather than from the head of each list, because a
  // course with no skills -- or a skill with no exercises -- would otherwise leave these pointing at
  // a value the dropdown does not offer. The browser would show the first option while the state
  // said something else, and the upload would be filed against a selection nobody made.
  const [skillCode, setSkillCode] = useState(
    () => skillsInCourse(catalog, catalog.courses[0]?.slug ?? "")[0]?.code ?? "",
  );
  const [exerciseSlug, setExerciseSlug] = useState(
    () => exercisesInSkill(catalog, skillCode)[0]?.slug ?? "",
  );
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [finished, setFinished] = useState<Finished | null>(null);

  // Cascading filters, derived rather than stored. A second piece of state for "the skills in this
  // course" is state that can disagree with the first, and every bug from that disagreement is a
  // dropdown offering a skill `requestUploadUrl` will refuse with "that skill is not part of that
  // course". Derived means the options can only ever be consistent with what is selected.
  const skills = skillsInCourse(catalog, courseSlug);
  const exercises = exercisesInSkill(catalog, skillCode);

  // Changing a level invalidates every level below it, and the state is reset here rather than
  // patched in the handler: one place decides what a selection implies, so the dropdowns and the
  // action argument cannot be updated in two places and drift.
  function chooseCourse(nextCourseSlug: string) {
    setCourseSlug(nextCourseSlug);
    const nextSkillCode = skillsInCourse(catalog, nextCourseSlug)[0]?.code ?? "";
    setSkillCode(nextSkillCode);
    setExerciseSlug(exercisesInSkill(catalog, nextSkillCode)[0]?.slug ?? "");
  }

  function chooseSkill(nextSkillCode: string) {
    setSkillCode(nextSkillCode);
    setExerciseSlug(exercisesInSkill(catalog, nextSkillCode)[0]?.slug ?? "");
  }

  async function handleSubmit(formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = formEvent.currentTarget;
    const fileInput = form.elements.namedItem("audio") as HTMLInputElement | null;
    const file = fileInput?.files?.[0];

    if (!file) {
      setError("Choose a file to upload.");
      return;
    }

    // The server re-checks everything this checks. These two are here to save a teacher a round trip
    // and a pending row they would have to abandon: the copy is read from `mime.ts` and `limits.ts`
    // rather than written out, so the client cannot drift from the server's wording (spec §9 asks for
    // a precise, actionable reason, and a client that says "too big" is not that).
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(`Audio files must be ${MAX_UPLOAD_MB} MB or smaller (${MAX_UPLOAD_BYTES} bytes).`);
      return;
    }
    if (!isAllowedAudioMimeType(file.type)) {
      setError(
        `"${file.type}" is not an accepted audio type. Use one of: ${ALLOWED_AUDIO_MIME_TYPES.join(", ")}.`,
      );
      return;
    }

    // Held in one variable and reused for both the action and the PUT below. `file.type` is the
    // only value the two must agree on, and the agreement is invisible in the code: the presigned URL
    // has `content-type` bound into its signature, so R2 refuses the request with a bare 403 if the
    // header differs by so much as a `; charset=` suffix. Retyping the value at either call site is
    // how that happens, so it is typed once.
    const mimeType = file.type;

    setPending(true);
    setError(null);
    setStatus(null);
    setFinished(null);

    try {
      const requested = await requestUploadUrl({
        courseSlug,
        skillCode,
        exerciseSlug,
        mimeType,
        sizeBytes: file.size,
      });

      if (!requested.ok) {
        setError(requested.error);
        return;
      }

      // Straight to the bucket. No `credentials`, because the presigned query string is the
      // authorization and cookies must not travel to a third-party origin; no redirect follow,
      // because a redirect would replay the body against a URL that was not signed.
      const put = await fetch(requested.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: file,
      });

      if (!put.ok) {
        // Stop here. `finalizeUpload` would HEAD an object that was never written, so the row would
        // stay `pending` forever and the teacher would be told the recording could not be recorded --
        // which is a different problem from the one they have, and points them at the wrong file.
        // The status is reported because a 403 means the signed content type did not match (or the
        // bucket has no CORS rule for this origin, spec §10) while a 5xx means R2 itself.
        setError(
          `The audio store refused the file (HTTP ${put.status}). ` +
            `Nothing was recorded, so the upload can be tried again.`,
        );
        return;
      }

      const durationMs = await measureDurationMs(file);

      const finalized = await finalizeUpload(
        requested.mediaAssetId,
        durationMs === null ? undefined : durationMs,
      );

      if (!finalized.ok) {
        setError(finalized.error);
        return;
      }

      setStatus(requested.mediaAssetId);
      setFinished({
        mediaAssetId: requested.mediaAssetId,
        objectKey: requested.objectKey,
        durationMs,
      });

      // Cleared so the same file cannot be submitted twice by accident: a second submit would mint a
      // second pending row and orphan the first.
      if (fileInput) fileInput.value = "";
    } catch {
      // A thrown Server Action, or a `fetch` that never reached the bucket. Either way nothing was
      // recorded and the teacher can try again; the underlying message is dropped rather than shown
      // because it is an SDK or driver string that names hosts and tells the teacher nothing they can
      // act on (spec §9).
      setError("The upload could not be completed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="audio-course">Course</Label>
        <select
          id="audio-course"
          data-testid="audio-course"
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
          value={courseSlug}
          onChange={(event) => chooseCourse(event.target.value)}
        >
          {catalog.courses.map((course) => (
            <option key={course.slug} value={course.slug}>
              {course.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="audio-skill">Skill</Label>
        <select
          id="audio-skill"
          data-testid="audio-skill"
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
          value={skillCode}
          onChange={(event) => chooseSkill(event.target.value)}
        >
          {skills.map((skill) => (
            <option key={skill.code} value={skill.code}>
              {skill.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="audio-exercise">Exercise</Label>
        <select
          id="audio-exercise"
          data-testid="audio-exercise"
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
          value={exerciseSlug}
          onChange={(event) => setExerciseSlug(event.target.value)}
        >
          {exercises.map((exercise) => (
            <option key={exercise.slug} value={exercise.slug}>
              {exercise.isPublished ? exercise.title : `${exercise.title} (draft)`}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="audio-file">Audio file</Label>
        <Input
          id="audio-file"
          data-testid="audio-file"
          name="audio"
          type="file"
          accept={ALLOWED_AUDIO_MIME_TYPES.join(",")}
        />
      </div>

      {/* Errors render as React text. `requestUploadUrl` echoes the declared MIME type back in its
          message, which is client input, so a string that reached this component can contain
          attacker-influenced characters -- and `assertAllowedAudioMimeType` only bounds and escapes
          it, it does not make it safe to inject. React escapes every one of these, and
          `dangerouslySetInnerHTML` must never appear in this file. */}
      {error ? (
        <p role="alert" data-testid="audio-error" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {status ? (
        <p data-testid="audio-status" className="text-sm">
          Media asset {status}
          {finished?.durationMs ? ` (${finished.durationMs} ms)` : ""} recorded.
        </p>
      ) : null}

      <Button type="submit" data-testid="audio-submit" disabled={pending} className="w-full">
        {pending ? "Uploading…" : "Upload"}
      </Button>
    </form>
  );
}

/**
 * The cap in the unit the message uses, read from `limits.ts` rather than written out here.
 *
 * A second copy of the number is a second thing to change when the cap changes: the constant is
 * what the server enforces, and a stale client copy would either refuse a file the server accepts or
 * -- worse -- let a teacher through to a round trip that is going to be refused anyway. The unit is
 * derived the same way `mime.ts` derives it, so the two messages read identically.
 */
const MAX_UPLOAD_MB = MAX_UPLOAD_BYTES / (1024 * 1024);

/**
 * Reads a recording's length from the browser, or `null` when the browser cannot tell.
 *
 * The measurement is local and free: an `Audio` element over an object URL for the file the teacher
 * already picked, with nothing sent anywhere and no server round trip. `URL.revokeObjectURL` is
 * called on every exit path from a `finally`, because an object URL holds the whole file alive in
 * memory and a teacher who uploads repeatedly would otherwise accumulate one file per attempt.
 *
 * Two guards, both about what a mis-decoded file reports:
 *
 * - `duration` is `Infinity` for a stream whose length the browser cannot determine, and `NaN` for a
 *   file it failed to decode at all. `Infinity` is not JSON-serialisable, so passing it through the
 *   Server Action call throws in the serializer rather than reaching the server, and `NaN` becomes
 *   `null` and is then dropped by the action's own schema -- so the upload would fail over a number
 *   nothing verifies anyway. `finalizeUpload` records `duration_ms` only when it is supplied
 *   (spec §4.2), so omitting it is a supported outcome and not a worse one.
 * - A timeout, because `loadedmetadata` never fires for a file the browser gives up on, and a submit
 *   that never resolves leaves the teacher looking at a button that does nothing forever.
 *
 * The promise never rejects: every path returns a number or `null`.
 */
async function measureDurationMs(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);

  try {
    return await new Promise<number | null>((resolve) => {
      const audio = new Audio();

      const timer = setTimeout(() => {
        audio.src = "";
        resolve(null);
      }, DURATION_TIMEOUT_MS);

      audio.addEventListener("loadedmetadata", () => {
        clearTimeout(timer);
        const seconds = audio.duration;
        audio.src = "";

        if (!Number.isFinite(seconds) || seconds <= 0) {
          resolve(null);
          return;
        }

        // Rounded rather than truncated, because the column is an integer and the server's schema
        // requires one: a fractional value is dropped by `finalizeUpload` rather than refused, so the
        // rounding is about recording the length rather than about avoiding an error.
        resolve(Math.round(seconds * 1000));
      });

      // `error` fires for a container the browser cannot decode, and is the other exit from
      // `loadedmetadata` never arriving.
      audio.addEventListener("error", () => {
        clearTimeout(timer);
        resolve(null);
      });

      audio.preload = "metadata";
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The two cascade filters, as module functions rather than inline expressions.
 *
 * They are referenced by the state initialisers above, which run during the first render, so they
 * cannot be values computed after them -- and giving them names is what makes the reset rules
 * readable at the point they are used rather than three times in three slightly different forms.
 */
function skillsInCourse(catalog: UploadCatalog, courseSlug: string): CatalogSkill[] {
  return catalog.skills.filter((skill) => skill.courseSlugs.includes(courseSlug));
}

function exercisesInSkill(catalog: UploadCatalog, skillCode: string): CatalogExercise[] {
  return catalog.exercises.filter((exercise) => exercise.skillCode === skillCode);
}

/**
 * Ten seconds for metadata on a file the browser has already got in memory.
 *
 * Long enough that a slow machine is not reported as an undecodable file, short enough that a wedged
 * decode does not look like a hung request. Nothing is lost by giving up: the duration is an
 * untrusted hint (spec §4.2) and its absence is handled.
 */
const DURATION_TIMEOUT_MS = 10_000;
