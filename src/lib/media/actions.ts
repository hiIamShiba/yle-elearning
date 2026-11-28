"use server";

import { z } from "zod";

import { firstIssueMessage } from "@/lib/auth/schemas";
import { requireAuth } from "@/lib/auth/require-auth";
import { requireRole } from "@/lib/auth/require-role";
import {
  MEDIA_NOT_AVAILABLE,
  MEDIA_TEMPORARILY_UNAVAILABLE,
  MediaValidationError,
} from "@/lib/media/errors";
import {
  assertAllowedAudioMimeType,
  assertAllowedImageMimeType,
  assertImageUploadSizeWithinLimit,
  assertUploadSizeWithinLimit,
  isAllowedAudioMimeType,
  isAllowedImageMimeType,
  type AllowedAudioMimeType,
  type AllowedImageMimeType,
} from "@/lib/media/mime";
import { buildImageObjectKey, buildMediaObjectKey, type MediaObjectKey } from "@/lib/media/object-key";
import {
  attachAssetToItem,
  createPendingAsset,
  findVisibleAsset,
  finalizeAsset,
  linkMediaAssetToExercise,
  readAssetAsService,
  readObjectKeyAsService,
  resolveUploadTarget,
} from "@/lib/media/register";
import { headObject, presignDownloadUrl, presignUploadUrl } from "@/lib/media/storage";

/**
 * The four Server Actions, and the only place the database module and the R2 module meet.
 *
 * Every function here authorizes first, validates second, delegates third and shapes the result
 * fourth. The order is the whole design rather than a style preference:
 *
 * - `requireRole` / `requireAuth` run before anything is read or written, and outside any
 *   `try`, because `redirect` signals by throwing and swallowing it would turn "signed out" into a
 *   resolved `{ ok: false }` that a form renders as a validation problem.
 * - Nothing is written before every validation has passed, so a rejected request leaves no row
 *   (spec §4.1). That is why the lookups and the assertions precede `createPendingAsset` rather
 *   than sitting next to it.
 * - Copy is split by audience, per spec §9. A teacher is told the file was too large or the type
 *   is unsupported, because only they can fix it; a student is told one sentence that is identical
 *   for every failure, because a distinguishable answer turns asset ids into an enumeration oracle
 *   for unpublished exercises. The two generic strings live in `errors.ts` because a `"use server"`
 *   file may only export async functions.
 *
 * Inputs are parsed with Zod before use. `requestUploadUrl` takes `unknown` for that reason --
 * a typed parameter would let a Client Component call it with a value its own compiler believed,
 * which is worth nothing, since types are erased before the request is sent.
 */

/** What `requestUploadUrl` reports back. The id is the durable half of the answer. */
export type UploadUrlResult =
  | { ok: true; mediaAssetId: string; uploadUrl: string; objectKey: string; expiresAt: string }
  | { ok: false; error: string };

/**
 * A failure with nothing for the caller to do but try again.
 *
 * Every entry point collapses to this rather than re-deriving it, so a form cannot end up with two
 * spellings of the same state.
 */
type ActionResult = { ok: true } | { ok: false; error: string };

/**
 * Shape only. The MIME allowlist and the size cap belong to `mime.ts`, which owns the wording a
 * teacher reads -- "the browser reported audio/ogg" and "10 MB or smaller" are the two halves of
 * fixing an upload. A Zod `enum` here would type-check beautifully and replace both with
 * "invalid enum value".
 *
 * `sizeBytes: z.number()` rather than a bounded integer for the same reason: `NaN`, a negative
 * count and a fractional one are all rejected by `assertUploadSizeWithinLimit` with a message that
 * explains what was expected.
 */
const requestUploadUrlSchema = z.object({
  courseSlug: z.string().min(1, "Choose a course for this recording."),
  skillCode: z.string().min(1, "Choose a skill for this recording."),
  exerciseSlug: z.string().min(1, "Choose an exercise for this recording."),
  exerciseType: z.string().min(1, "Choose an exercise type for this recording."),
  mimeType: z.string(),
  sizeBytes: z.number(),
});

/**
 * The identifier every media path takes, checked as a UUID before it reaches a query.
 *
 * `AGENTS.md` §4 requires externally supplied input to be validated at the boundary, and the reason
 * it earns its place here is not injection -- PostgREST parameterises every value it is given -- but
 * the shape of the failure. A malformed id sent straight into `.eq("id", ...)` comes back as a
 * Postgres `22P02 invalid input syntax for type uuid`, which reaches the caller as
 * `MEDIA_TEMPORARILY_UNAVAILABLE`: a typo would be reported as the audio store being down, and the
 * one message that is safe to show a student is exactly the one that misleads here. Validating at
 * the boundary turns it into the specific message it actually is.
 *
 * The pattern is the one `gen_random_uuid()` produces, so every id this application has ever
 * written satisfies it. Uppercase is accepted, because a UUID copied out of a database client or a
 * log line is as likely to arrive in either case.
 */
const mediaAssetId = z.uuid("That is not a media asset id.");

/** As `mediaAssetId`, for the other half of an attach. */
const exerciseItemId = z.uuid("That is not an exercise item id.");

/**
 * `mediaAssetId` on its own: the whole input of `finalizeUpload` and `createPlaybackUrl`.
 *
 * `finalizeUpload`'s second parameter is deliberately absent. It is an untrusted hint that is
 * omitted rather than validated when it is not a usable measurement, and Zod v4's `z.number()`
 * rejects `NaN` and `Infinity` outright -- so putting it in this schema would turn "drop the
 * duration, finish the upload" into "refuse the upload", which is the opposite of the intent.
 */
const mediaAssetIdInput = z.object({ mediaAssetId });

/**
 * Both ids, and the bounds in shape only.
 *
 * Every *rule* about the bounds lives in `attachAssetToItem`, which is the only place that can
 * compare `endMs` against the recording's own duration and can therefore say which asset is at
 * fault. Zod's own failures name the offending field rather than the asset, which is why the
 * messages that carry an id all come from that module.
 */
const attachSchema = z.object({
  mediaAssetId,
  exerciseItemId,
  startMs: z.number().optional(),
  endMs: z.number().optional(),
});

const attachExerciseImageSchema = z.object({
  mediaAssetId,
  exerciseId: z.uuid("That is not an exercise id."),
  partId: z.uuid("That is not an exercise part id.").optional(),
  exerciseItemId: exerciseItemId.optional(),
  role: z.enum(["stimulus_image", "option_image"]),
  slotKey: z.string().trim().min(1).max(64).optional(),
  altText: z.string().trim().max(500).optional(),
});

/**
 * Narrowing an untrusted string to the allowlist, refusing with `mime.ts`'s own message.
 *
 * Both halves are needed and neither is redundant: the guard is a type predicate, and the assert is
 * what words the refusal a teacher has to act on. The assert returns `void`, so the compiler cannot
 * tell that it always throws and would keep `string` for `presignUploadUrl`. The throw below is
 * unreachable -- the assert has already thrown for every value the guard rejects -- and exists so
 * this returns the union without a cast, which is the one thing a cast here would silently undo.
 */
function requireAllowedAudioMimeType(value: string): AllowedAudioMimeType {
  if (isAllowedAudioMimeType(value)) return value;

  assertAllowedAudioMimeType(value);
  throw new MediaValidationError("Unreachable: the allowlist guard and the assertion disagreed.");
}

function requireAllowedImageMimeType(value: string): AllowedImageMimeType {
  if (isAllowedImageMimeType(value)) return value;

  assertAllowedImageMimeType(value);
  throw new MediaValidationError("Unreachable: the image allowlist guard and the assertion disagreed.");
}

/**
 * Adds the asset id to a message that could not name it.
 *
 * Spec §9: errors name the `mediaAssetId` and never a presigned URL. The pure helpers have no asset
 * in scope, so this is the only place the rule can be met for them.
 */
function forAsset(message: string, mediaAssetId: string): string {
  return `${message} (media asset ${mediaAssetId})`;
}

/**
 * Asks for a PUT that writes one object, on behalf of a teacher or admin.
 *
 * The sequence is fixed and load-bearing. `resolveUploadTarget` checks that the three slugs and the
 * exercise type name a real course, a skill linked to it and an exercise in that skill; the MIME
 * and size assertions check what the caller declared; `buildMediaObjectKey` mints the only key that
 * may ever be presigned; and only then is the row written. Everything that can reject the request
 * happens before `createPendingAsset`, so a teacher who uploads the wrong file type is not left
 * with an orphaned pending row to clean up.
 *
 * The row is created before the PUT, not after. That is the trade spec §5 makes: a failed or
 * expired upload is retried against the same asset id, and a `pending` row nobody finishes is
 * inert, whereas an object nobody recorded a row for is unreachable forever.
 *
 * The declared `sizeBytes` is client input and is checked against the cap only. It is re-checked
 * against what R2 reports at finalize, which is the check that actually holds -- review focus 1 is
 * a teacher declaring a small file and PUTting a large one.
 */
export async function requestUploadUrl(input: unknown): Promise<UploadUrlResult> {
  const profile = await requireRole("teacher", "admin");

  const parsed = requestUploadUrlSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  const { courseSlug, skillCode, exerciseSlug, exerciseType, sizeBytes } = parsed.data;

  try {
    // Resolved and discarded, and the discard is the point rather than an oversight: what
    // `requestUploadUrl` needs is proof that the three slugs name a real course, a skill linked to
    // it and an exercise in that skill, and `media_assets` records no relationship to any of them.
    // The ids come back for a caller that has to record one; the key is built from the slugs,
    // which `buildMediaObjectKey` has already proven safe to put in a path.
    //
    // The exercise is identified by slug *and* type, because the unique key on `exercises` is
    // (skill_id, slug, exercise_type) and a slug alone can now name two of them. `maybeSingle()`
    // refuses two rows rather than picking one, so omitting the type would turn a second exercise
    // under a skill into a reported outage instead of the request it is.
    await resolveUploadTarget({ courseSlug, skillCode, exerciseSlug, exerciseType }, profile);

    const mimeType = requireAllowedAudioMimeType(parsed.data.mimeType);
    assertUploadSizeWithinLimit(sizeBytes);

    const objectKey = buildMediaObjectKey({ courseSlug, skillCode, exerciseSlug, mimeType });

    // `created_by` is the profile `requireRole` returned, never anything from `input`.
    const mediaAssetId = await createPendingAsset({ objectKey, mimeType, createdBy: profile.id });

    const { url, expiresAt } = await presignUploadUrl(objectKey, mimeType);

    return { ok: true, mediaAssetId, uploadUrl: url, objectKey, expiresAt };
  } catch (error) {
    // A validation failure keeps its own wording: only a teacher can act on "that file was 14 MB",
    // and no teacher ever reads this copy. Anything else is the store being unreachable, which spec
    // §9 separates from a refusal so the UI can offer "try again" instead of asking the teacher to
    // re-record a file that was never the problem.
    if (error instanceof MediaValidationError) {
      return { ok: false, error: error.message };
    }

    return { ok: false, error: MEDIA_TEMPORARILY_UNAVAILABLE };
  }
}

/**
 * Accepts an upload the browser has finished, after checking the bytes R2 actually holds.
 *
 * All three checks come from one HEAD, and none of them can be done from the request: whether the
 * object exists, whether it is within the cap, and whether its content type is the one that was
 * signed. A HEAD reporting an object larger than the cap, or typed as something else, is a refusal
 * and the row stays `pending` -- the bytes are not what was validated, so recording them would
 * create a `ready` row pointing at content this application never agreed to store.
 *
 * The content type is compared exactly, including when the row has none recorded. An absent type
 * cannot match a present one, and it must not be coerced into matching: the presigner signed the
 * literal string the client was told to send.
 *
 * `durationMs` is the one client-supplied number in the phase and is deliberately not validated
 * against anything. The browser measured it, nothing verifies it until Phase 03 needs it, and it
 * takes no part in any decision here. A value that is not a whole, non-negative number of
 * milliseconds is dropped rather than failing an upload whose bytes are already in the bucket; the
 * column's CHECK is the backstop.
 */
export async function finalizeUpload(
  mediaAssetId: string,
  durationMs?: number,
): Promise<ActionResult> {
  const profile = await requireRole("teacher", "admin");

  // Parsed even though the parameter is typed: the declared type is erased before the request
  // reaches this function, so it describes the callers in the repository and nothing that arrives
  // over the wire. The schema does not transform, so `mediaAssetId` below is the validated value.
  const parsed = mediaAssetIdInput.safeParse({ mediaAssetId });
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    // Service role: the caller was authorized by role a line ago, and `findVisibleAsset` would be
    // the wrong tool here because it only returns the columns a student may read.
    const asset = await readAssetAsService(mediaAssetId, profile);
    if (!asset) {
      return { ok: false, error: `No media asset with id ${mediaAssetId}.` };
    }
    // Finalization is one-way. A replay must not change duration under a published segment.
    if (asset.uploadState === "ready") return { ok: true };

    // The key came from a row rather than from a request body, which is the only reason this cast
    // is safe: `MediaObjectKey` is a brand on an origin, not a validation.
    const head = await headObject(asset.objectKey as MediaObjectKey);

    if (!head) {
      return {
        ok: false,
        error: forAsset("The upload did not complete, so there is nothing to record.", mediaAssetId),
      };
    }

    // `size_bytes` is what R2 reports, never what the browser declared. Note what this does *not*
    // check: a HEAD length of zero means "R2 did not say", not "the file is empty", and treating it
    // as proof of an empty object would reject a real upload over a truncated response (spec §6
    // accepts a zero-byte object rather than rejecting it here).
    try {
      if (isAllowedImageMimeType(asset.mimeType ?? "")) {
        assertImageUploadSizeWithinLimit(head.sizeBytes);
      } else {
        assertUploadSizeWithinLimit(head.sizeBytes);
      }
    } catch (error) {
      // `mime.ts` owns the bound and its wording; the asset id is appended here because the pure
      // helper has no asset in scope, which is the one half of the rule only this call site can
      // meet. Anything else is re-thrown to the retryable message below.
      if (error instanceof MediaValidationError) {
        return { ok: false, error: forAsset(error.message, mediaAssetId) };
      }

      throw error;
    }

    if (head.contentType !== asset.mimeType) {
      return {
        ok: false,
        error: forAsset(
          `The stored file has content type ${head.contentType ?? "(none)"}, not the ` +
            `${asset.mimeType ?? "(none)"} it was uploaded as. Upload the file again.`,
          mediaAssetId,
        ),
      };
    }

    const parsedDuration = z.number().int().nonnegative().safeParse(durationMs);

    await finalizeAsset({
      mediaAssetId,
      sizeBytes: head.sizeBytes,
      ...(parsedDuration.success ? { durationMs: parsedDuration.data } : {}),
    });

    return { ok: true };
  } catch {
    // Every remaining failure is the store: a query that did not answer, or an unreachable bucket.
    // Spec §9 makes that retryable rather than a refusal, and the underlying error is dropped
    // rather than shown to a teacher who cannot act on an SDK message.
    return { ok: false, error: forAsset(MEDIA_TEMPORARILY_UNAVAILABLE, mediaAssetId) };
  }
}

/**
 * Files a finished recording against one exercise item.
 *
 * `register.ts` owns every rule that needs the asset row -- `ready` first, bounds resolved against
 * the recorded duration, the item confirmed before anything is written -- so this stays
 * authorization, parsing and result shaping. All three failures a teacher can cause here are
 * named, because a teacher can act on all of them: a pending asset tells them the upload did not
 * finish, an unknown duration tells them to supply the bounds, and a bad id tells them which
 * dropdown was wrong.
 */
export async function attachMediaToItem(input: {
  mediaAssetId: string;
  exerciseItemId: string;
  startMs?: number;
  endMs?: number;
}): Promise<{ ok: true; segmentId: string } | { ok: false; error: string }> {
  const profile = await requireRole("teacher", "admin");

  // Parsed even though the parameter is typed: the declared type is erased before the request
  // reaches this function, so it describes the callers in the repository and nothing that arrives
  // over the wire.
  const parsed = attachSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    const segmentId = await attachAssetToItem(parsed.data, profile);
    return { ok: true, segmentId };
  } catch (error) {
    if (error instanceof MediaValidationError) {
      return { ok: false, error: error.message };
    }

    return { ok: false, error: forAsset(MEDIA_TEMPORARILY_UNAVAILABLE, parsed.data.mediaAssetId) };
  }
}

/**
 * Hands a signed-in caller a short-lived GET for a recording they are entitled to hear.
 *
 * The three steps are in this order because that is the authorization model, not because they
 * happen to be convenient:
 *
 * 1. `findVisibleAsset` runs on the cookie-scoped client, so the §8.1 policy decides. Zero rows
 *    means not available -- no application-side published check is consulted, and no reason is
 *    disclosed.
 * 2. Only once the row is proven visible does `readObjectKeyAsService` read `object_key` through
 *    the service role, which bypasses the policy that just protected it. That borrowed safety is
 *    the whole reason the two steps are separate, and it is why the second cannot come first.
 * 3. The presign is last, and short-lived: a presigned URL is a bearer token that performs its
 *    operation with none of the checks above, so nothing persists it and nothing logs it.
 *
 * Every failure returns `MEDIA_NOT_AVAILABLE` -- absent, still uploading and belonging to an
 * unpublished exercise alike. That is not tidiness: a caller who can tell those apart can enumerate
 * ids and learn which drafts exist. Staff are given the same string, which discloses nothing to
 * them (they can already read every row through the `*_staff` policies) and keeps a second message
 * out of the file.
 *
 * The published rule is therefore enforced twice -- once by the database and once by refusing to
 * proceed past a row it would not return -- which is what makes a future bug here survivable.
 */
export async function createPlaybackUrl(
  mediaAssetId: string,
): Promise<
  { ok: true; url: string; expiresAt: string; durationMs: number | null } | { ok: false; error: string }
> {
  await requireAuth();

  // Parsed even though the parameter is typed, for the reason given in `attachMediaToItem`. This
  // particular message is one a caller can safely be shown: a malformed id cannot name an existing
  // asset, so distinguishing it from "not available" opens no enumeration route -- guessing a
  // valid UUID is the hard part, and that has to succeed before this branch is ever reached.
  const parsed = mediaAssetIdInput.safeParse({ mediaAssetId });
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    const visible = await findVisibleAsset(mediaAssetId);
    if (!visible) {
      return { ok: false, error: MEDIA_NOT_AVAILABLE };
    }

    const objectKey = await readObjectKeyAsService(mediaAssetId);
    if (!objectKey) {
      // The row was visible a moment ago and is not now, which is a delete racing this request.
      // "Not available" is the true answer rather than a second message to keep in step.
      return { ok: false, error: MEDIA_NOT_AVAILABLE };
    }

    const { url, expiresAt } = await presignDownloadUrl(objectKey as MediaObjectKey);

    return { ok: true, url, expiresAt, durationMs: visible.durationMs };
  } catch {
    // A store outage must not read as "you are not allowed", or a student whose audio would have
    // played is told the recording does not exist. Spec §9: retryable, and never the denial. The
    // underlying error is dropped rather than shown to a caller who cannot act on an SDK message.
    return { ok: false, error: MEDIA_TEMPORARILY_UNAVAILABLE };
  }
}

/**
 * Signs a PUT URL for a private exercise image (`image/png`, `image/jpeg`, `image/webp`)
 * and records the pending `media_assets` row with `asset_kind = 'image'`.
 */
export async function requestImageUploadUrl(input: unknown): Promise<UploadUrlResult> {
  const profile = await requireRole("teacher", "admin");

  const parsed = requestUploadUrlSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  const { courseSlug, skillCode, exerciseSlug, exerciseType, sizeBytes } = parsed.data;

  try {
    await resolveUploadTarget({ courseSlug, skillCode, exerciseSlug, exerciseType }, profile);

    const mimeType = requireAllowedImageMimeType(parsed.data.mimeType);
    assertImageUploadSizeWithinLimit(sizeBytes);

    const objectKey = buildImageObjectKey({ courseSlug, skillCode, exerciseSlug, mimeType });

    const mediaAssetId = await createPendingAsset({
      objectKey,
      mimeType,
      createdBy: profile.id,
      assetKind: "image",
    });

    const { url, expiresAt } = await presignUploadUrl(objectKey, mimeType);

    return { ok: true, mediaAssetId, uploadUrl: url, objectKey, expiresAt };
  } catch (error) {
    if (error instanceof MediaValidationError) {
      return { ok: false, error: error.message };
    }

    return { ok: false, error: MEDIA_TEMPORARILY_UNAVAILABLE };
  }
}

/**
 * Links a finalized private image asset to an owned draft exercise, part, or item.
 */
export async function attachImageToExercise(
  input: unknown,
): Promise<{ ok: true; linkId: string } | { ok: false; error: string }> {
  const profile = await requireRole("teacher", "admin");

  const parsed = attachExerciseImageSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: firstIssueMessage(parsed.error) };
  }

  try {
    const linkId = await linkMediaAssetToExercise(parsed.data, profile);
    return { ok: true, linkId };
  } catch (error) {
    if (error instanceof MediaValidationError) {
      return { ok: false, error: error.message };
    }

    return { ok: false, error: forAsset(MEDIA_TEMPORARILY_UNAVAILABLE, parsed.data.mediaAssetId) };
  }
}

