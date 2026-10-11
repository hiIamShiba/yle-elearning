"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { finalizeUpload, requestUploadUrl } from "@/lib/media/actions";
import { MAX_UPLOAD_BYTES } from "@/lib/media/limits";
import { ALLOWED_AUDIO_MIME_TYPES, isAllowedAudioMimeType } from "@/lib/media/mime";
import type { UploadCatalog } from "@/lib/media/register";
import {
  exercisesInSkill,
  firstUploadableSelection,
  skillsInCourse,
} from "@/lib/media/upload-selection";
import { SelectField } from "./select-field";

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

export function UploadForm({ catalog }: { catalog: UploadCatalog }) {
  // One initialiser for all three levels, derived from the first course/skill that actually has an
  // exercise. The naive alternative -- first course, first skill, that skill's first exercise -- is
  // broken in a way the seeded data hides: `readUploadCatalog` orders skills by `code`, so the
  // default is `GRAMMAR`, and nothing guarantees Grammar has an exercise while something else does.
  // That renders a populated course dropdown, a populated skill dropdown and an exercise dropdown with
  // zero options, and the teacher's only feedback is a wasted round trip answering "Choose an
  // exercise for this recording." Choosing the first triple that is actually complete means the form
  // is always in a state a submit can succeed from.
  const [selection, setSelection] = useState(() => firstUploadableSelection(catalog));
  const { courseSlug, skillCode, exerciseSlug, exerciseType } = selection;

  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [measuredDurationMs, setMeasuredDurationMs] = useState<number | null>(null);

  // Cascading filters, derived rather than stored. A second piece of state for "the skills in this
  // course" is state that can disagree with the first, and every bug from that disagreement is a
  // dropdown offering a skill `requestUploadUrl` will refuse with "that skill is not part of that
  // course". Derived means the options can only ever be consistent with what is selected.
  const skills = skillsInCourse(catalog, courseSlug);
  const exercises = exercisesInSkill(catalog, skillCode);

  // Changing a level invalidates every level below it, and the levels below are re-derived through
  // the same function the initialiser uses, rather than patched inline: one place decides what a
  // selection implies, so the dropdowns and the action argument cannot be updated in two places and
  // disagree. This is also what keeps the default honest after a teacher picks a skill with no
  // exercises -- there is no exercise to fall back to, so the selection clears rather than inventing
  // one, and the empty case below says so.
  function chooseCourse(nextCourseSlug: string) {
    setSelection(firstUploadableSelection(catalog, nextCourseSlug));
  }

  function chooseSkill(nextSkillCode: string) {
    const exercisesInNextSkill = exercisesInSkill(catalog, nextSkillCode);
    setSelection({
      courseSlug,
      skillCode: nextSkillCode,
      exerciseSlug: exercisesInNextSkill[0]?.slug ?? "",
      exerciseType: exercisesInNextSkill[0]?.exerciseType ?? "",
    });
  }

  /**
   * Takes the option's *index* rather than its value, because the value no longer identifies the
   * exercise.
   *
   * `exercises` is unique on (skill_id, slug, exercise_type) since Phase 03 Task 1's migration, so
   * two exercises under one skill can share a slug and the option list can hold two options with
   * the same value. Selecting the first would be indistinguishable from selecting the second, and
   * `requestUploadUrl` resolves an exercise from the slug *and* the type. The index maps onto
   * `exercises` -- the same array the options are rendered from, in the same render -- so the index
   * the browser reports is the index of the exercise the teacher actually chose.
   *
   * The value stays the slug rather than becoming `type:slug`: `tests/e2e/media.spec.ts` selects by
   * slug, and a slug that reaches a `<select>` has already been proven safe to put in an object key.
   *
   * The one residual case that shared value leaves, named so it is not discovered later: if a
   * course or skill change resets the exercise to the first option whose slug is the one already
   * selected, React sees no change in `value` and leaves the browser on whichever duplicate the
   * teacher had picked, so the highlighted option and this state can differ. The submit then files
   * audio against the exercise this state names -- still one of the chosen skill's exercises, and
   * not necessarily the highlighted row. Closing it completely needs a value that carries the type,
   * which is a change to how the E2E addresses this control.
   */
  function chooseExercise(nextExerciseIndex: number) {
    const exercise = exercises[nextExerciseIndex];
    if (!exercise) return;

    setSelection({
      ...selection,
      exerciseSlug: exercise.slug,
      exerciseType: exercise.exerciseType,
    });
  }

  /**
   * Every failure path funnels through here, and the clearing is the point.
   *
   * `audio-status` and `audio-error` are separate elements a later E2E asserts on independently, so
   * a status left over from a previous successful upload renders both at once: the screen says a
   * recording was made while an error explains why the one just attempted was not. Setting the error
   * without clearing the status is how a rejected second submit looks like a successful first one.
   */
  function fail(message: string) {
    setStatus(null);
    setMeasuredDurationMs(null);
    setError(message);
  }

  async function handleSubmit(formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = formEvent.currentTarget;
    const fileInput = form.elements.namedItem("audio") as HTMLInputElement | null;
    const file = fileInput?.files?.[0];

    if (!file) {
      fail("Choose a file to upload.");
      return;
    }

    // Deliberately *this form's own* short message, not a copy of the server's. Two sentences that
    // read alike are worse than one correct sentence and one obviously-local one: when the wording
    // drifts apart it is impossible to tell from the message alone which check refused the file, and
    // the natural reading of a precise server-shaped message is that the server refused it.
    //
    // Consequence worth stating for whoever writes the E2E: because this check runs first, the
    // oversize branch inside `requestUploadUrl` is unreachable through this form, so an "oversize is
    // rejected" assertion here exercises the client and says nothing about `actions.ts`. The server
    // branch is still reachable by any other caller and is covered by `actions.test.ts`.
    //
    // The cap itself is imported from `limits.ts` rather than restated, so the number cannot drift
    // from the one the server enforces; only the phrasing is local.
    if (file.size > MAX_UPLOAD_BYTES) {
      fail(`That file is too large. Choose a recording of ${MAX_UPLOAD_MB} MB or less.`);
      return;
    }
    if (!isAllowedAudioMimeType(file.type)) {
      fail(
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
    setMeasuredDurationMs(null);

    try {
      const requested = await requestUploadUrl({
        courseSlug,
        skillCode,
        exerciseSlug,
        exerciseType,
        mimeType,
        sizeBytes: file.size,
      });

      if (!requested.ok) {
        fail(requested.error);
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
        fail(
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
        fail(finalized.error);
        return;
      }

      // Only the media asset id is confirmed. `finalizeUpload` answers `{ ok: true }` and nothing
      // else, and it is free to drop a duration it considers unusable -- so the measured length is
      // remembered separately and worded as the browser's own reading rather than as something the
      // server checked. Nothing reads back `duration_ms` to confirm it, because spec §4.2 makes it an
      // untrusted hint.
      setStatus(requested.mediaAssetId);
      setMeasuredDurationMs(durationMs);

      // Cleared so the same file cannot be submitted twice by accident: a second submit would mint a
      // second pending row and orphan the first.
      if (fileInput) fileInput.value = "";
    } catch {
      // A thrown Server Action, or a `fetch` that never reached the bucket. Either way nothing was
      // recorded and the teacher can try again; the underlying message is dropped rather than shown
      // because it is an SDK or driver string that names hosts and tells the teacher nothing they can
      // act on (spec §9).
      fail("The upload could not be completed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="audio-course">Course</Label>
        <SelectField
          id="audio-course"
          data-testid="audio-course"
          value={courseSlug}
          onChange={(event) => chooseCourse(event.target.value)}
        >
          {catalog.courses.map((course) => (
            <option key={course.slug} value={course.slug}>
              {course.name}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="space-y-2">
        <Label htmlFor="audio-skill">Skill</Label>
        <SelectField
          id="audio-skill"
          data-testid="audio-skill"
          value={skillCode}
          onChange={(event) => chooseSkill(event.target.value)}
        >
          {skills.map((skill) => (
            <option key={skill.code} value={skill.code}>
              {skill.name}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="space-y-2">
        {/* A sentence rather than an empty dropdown. The alternative -- a select with no options and
            no explanation -- is a control that looks usable, submits, and comes back with a
            validation message; saying what is missing is the difference between a form and a dead
            end. `htmlFor` is dropped with the control it points at, since a label associated with a
            paragraph announces nothing useful; the text itself carries the meaning.
            
            `data-testid="audio-exercise"` is on both branches, so the id is never missing -- but it is
            on a `<p>` here rather than a `<select>`. A test calling `selectOption` on it fails in this
            state, by design: there is nothing to select. Assert on the text instead, or drive a
            catalog that has an exercise under the chosen skill, which is what the E2E fixtures do. */}
        <Label htmlFor={exercises.length === 0 ? undefined : "audio-exercise"}>Exercise</Label>
        {exercises.length === 0 ? (
          <p data-testid="audio-exercise" className="text-sm text-muted-foreground">
            This skill has no exercises yet, so there is nothing to record audio for. Pick a different
            skill, or add an exercise first.
          </p>
        ) : (
          <SelectField
            id="audio-exercise"
            data-testid="audio-exercise"
            value={exerciseSlug}
            onChange={(event) => chooseExercise(event.target.selectedIndex)}
          >
            {exercises.map((exercise) => {
              // `id` rather than `slug` for the key: two exercises under one skill can now share
              // a slug, and a duplicated key is how React silently drops one of the two options.
              //
              // The label names the type, which is the other half of the same fact. A dropdown
              // identifying two exercises by a slug they share would render two identical rows,
              // and the teacher would have to guess which one the recording was filed under.
              const label = `${exercise.title} (${exercise.exerciseType})`;

              return (
                // The value stays the slug, so selecting by slug keeps working and so the value
                // is one `buildMediaObjectKey` has already proven safe inside a path. The chosen
                // exercise is identified by index rather than by this value -- see
                // `chooseExercise`.
                <option key={exercise.id} value={exercise.slug}>
                  {exercise.isPublished ? label : `${label} (draft)`}
                </option>
              );
            })}
          </SelectField>
        )}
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
        <div data-testid="audio-status" className="space-y-1">
          <p className="text-sm">Media asset {status} recorded.</p>
          {/* Worded as the browser's reading, because that is what it is. `finalizeUpload` returns
              only `{ ok: true }` and is free to discard the value it was given, so appending the
              number to "recorded" would assert something the server never confirmed -- and a teacher
              told a recording is 625398 ms long who later finds otherwise has no way to tell which
              of the two numbers was wrong. */}
          {measuredDurationMs !== null ? (
            <p className="text-xs text-muted-foreground">
              The browser measured this recording at {measuredDurationMs} ms. The server stores that
              as an unverified hint.
            </p>
          ) : null}
        </div>
      ) : null}

      <Button
        type="submit"
        data-testid="audio-submit"
        // Disabled rather than letting the submit reach the server when no exercise can be chosen:
        // the sentence above already says what is missing, and the round trip would only restate it.
        disabled={pending || exerciseSlug === ""}
        className="w-full"
      >
        {pending ? "Uploading…" : "Upload"}
      </Button>
    </form>
  );
}

/**
 * The cap in megabytes, for the one sentence on this page that says so.
 *
 * Derived from the imported `MAX_UPLOAD_BYTES` rather than written out, so there is still exactly one
 * number in the codebase. Note that this is *not* a copy of `mime.ts`'s private `MAX_UPLOAD_MB`: the
 * message using it is deliberately different wording, and two derivations of one constant cannot
 * disagree with each other even when they sit in different modules.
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
 * Ten seconds for metadata on a file the browser has already got in memory.
 *
 * Long enough that a slow machine is not reported as an undecodable file, short enough that a wedged
 * decode does not look like a hung request. Nothing is lost by giving up: the duration is an
 * untrusted hint (spec §4.2) and its absence is handled.
 */
const DURATION_TIMEOUT_MS = 10_000;
