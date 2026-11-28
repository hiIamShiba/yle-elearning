import { MediaValidationError } from "@/lib/media/errors";
import {
  assertAllowedAudioMimeType,
  assertAllowedImageMimeType,
  extensionForMimeType,
  imageExtensionForMimeType,
  type AllowedAudioMimeType,
  type AllowedImageMimeType,
} from "@/lib/media/mime";

/**
 * An R2 object key this application minted.
 *
 * The brand is the security control, not documentation. `presignUploadUrl` accepts this type, so
 * a key taken from a request body — an ordinary `string` — does not compile at the call site
 * instead of silently presigning a path the caller chose. Widening this to `string` would leave
 * the builder's validation as the only thing between a teacher and another course's audio.
 */
export type MediaObjectKey = string & { readonly __brand: "MediaObjectKey" };

/**
 * The only shape a path segment may take: an ASCII letter or digit, then up to 63 more letters,
 * digits, dots, underscores or dashes.
 *
 * Two properties of this one pattern are doing the work, and both are easier to state as its
 * consequences than as separate checks:
 *
 * - Requiring an alphanumeric first character rejects a leading `.`, `/` and `-` in a single
 *   step. That is what refuses `.hidden`, `.` and `..`, and it is why a segment can never be
 *   mistaken for a path directive by anything that parses this key later.
 * - The character class then rejects `/`, `\`, whitespace, control characters, NUL, `%` and
 *   every non-ASCII code point, so a segment can neither add a path level nor smuggle a
 *   percent-escape past the encoding the presigner applies.
 *
 * The 64-character bound (`1` plus `{0,63}`) is a limit this application chose, not an R2 one:
 * the database check allows 512 characters for an entire key. It is here because every value in
 * this pipeline is short — a course slug, a skill code, an exercise slug — so the bound can be
 * tight enough to stop a pasted paragraph from becoming part of a key and of every log line
 * mentioning it, while still being unreachable by real content. A limit loose enough to be
 * irrelevant is one nobody can remember.
 */
const SAFE_KEY_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/**
 * The two segments that are traversal itself, named explicitly rather than left to the pattern.
 */
const TRAVERSAL_SEGMENTS = new Set([".", ".."]);

/**
 * `true` when `value` is safe to use as one `/`-separated segment of an object key.
 *
 * Only the pattern is load-bearing today: it rejects `.`, `..` and `%` on its own, because a
 * leading character must be alphanumeric and the rest is drawn from `[A-Za-z0-9._-]`. The two
 * checks after it are therefore unreachable tripwires rather than active filtering — they cannot
 * change the answer for any input the pattern accepts.
 *
 * They stay because the likeliest future edit to this file is loosening the pattern to allow
 * richer slugs, and a tripwire is what forces that edit to confront traversal and
 * percent-encoding rather than inherit them silently. The naive alternative — rejecting any value
 * containing `..` — is the reason the tripwire is worth writing down: that version breaks
 * legitimate slugs and still lets `a/../b` through, so it is not a safer substitute for the
 * pattern, it is only a different one.
 */
export function isSafeKeySegment(value: string): boolean {
  return SAFE_KEY_SEGMENT.test(value) && !TRAVERSAL_SEGMENTS.has(value) && !value.includes("%");
}

/**
 * Names the offending field and states the rule, without quoting the value.
 *
 * The field is the actionable part: a teacher who mistyped one of three identifiers cannot tell
 * which one from the message otherwise. The value is left out because it is arbitrary
 * caller-supplied text headed for a log line — a newline in it would split one record into two and
 * a pasted paragraph would land there whole — while adding nothing a teacher can act on, since the
 * message already gives the complete rule.
 *
 * The rules are spelled out in prose because nobody reading an upload error can read a regex, and
 * that makes this a second copy of the pattern rather than a view of it: a change to
 * `SAFE_KEY_SEGMENT` has to remember to change these words too.
 */
function assertSafeKeySegment(field: "courseSlug" | "skillCode" | "exerciseSlug", value: string): void {
  if (isSafeKeySegment(value)) return;

  throw new MediaValidationError(
    `The ${field} is not usable in a media object key. Use letters, digits, dots, underscores ` +
      `or dashes, starting with a letter or digit and at most 64 characters long.`,
  );
}

/**
 * Builds the key from three identifiers and an allowlisted MIME type, and nothing else.
 *
 * There is no filename parameter, and that omission is the design: the extension comes from the
 * validated type (`extensionForMimeType`) and every other segment is a database identifier, so
 * `Part 1-Test1-PET Test.mp3` and `sample.mp3` produce identical keys for the same exercise. The
 * spec has it the other way round too — the client supplies metadata, and a key arriving from a
 * client is a bug.
 *
 * Every input is validated before any part of the key is assembled, so an unsafe value cannot
 * produce a partial key that a later refactor might return.
 *
 * The MIME type is checked at runtime as well as by its type, and that check lives here rather
 * than only in `mime.ts` because this is the function that mints the key. `extensionForMimeType`
 * is total over `AllowedAudioMimeType`, not over every string a caller can hand it: at runtime
 * `EXTENSION_BY_MIME_TYPE["audio/ogg"]` is `undefined`, and a template literal would write
 * `{uuid}.undefined` into the key without complaint. Nothing in `media_assets_object_key_safe`
 * objects to that, so the row would be created and could never be served. A type is erased when
 * the process starts, so a value that arrived through an untyped request body, or through a cast
 * by a caller who believed it was validated, has to be re-checked where it is used.
 *
 * The trailing segment is a fresh UUID rather than something derived from the identifiers,
 * because `media_assets.object_key` is UNIQUE and the asset row is created before the bytes are
 * uploaded. A key derived from the exercise would collide with the existing row when a teacher
 * signs a second URL for the same exercise after a dropped connection, and would overwrite the
 * bytes the previous row points at. A random name leaves the abandoned object inert instead.
 *
 * `crypto.randomUUID()` is a platform global in Node and the browser; a uuid dependency would add
 * a package to solve something `AGENTS.md` section 5 says not to solve twice.
 *
 * `audio` is the asset type and is literal in Phase 02: audio is the only media this pipeline
 * accepts (`specs/r2-audio-access.md` section 2).
 */
export function buildMediaObjectKey(input: {
  courseSlug: string;
  skillCode: string;
  exerciseSlug: string;
  mimeType: AllowedAudioMimeType;
}): MediaObjectKey {
  assertSafeKeySegment("courseSlug", input.courseSlug);
  assertSafeKeySegment("skillCode", input.skillCode);
  assertSafeKeySegment("exerciseSlug", input.exerciseSlug);
  assertAllowedAudioMimeType(input.mimeType);

  const { courseSlug, skillCode, exerciseSlug, mimeType } = input;
  const fileName = `${crypto.randomUUID()}.${extensionForMimeType(mimeType)}`;

  return `courses/${courseSlug}/${skillCode}/${exerciseSlug}/audio/${fileName}` as MediaObjectKey;
}

/**
 * Builds a private R2 object key for an exercise image under `/images/` using the closed image MIME allowlist.
 */
export function buildImageObjectKey(input: {
  courseSlug: string;
  skillCode: string;
  exerciseSlug: string;
  mimeType: AllowedImageMimeType;
}): MediaObjectKey {
  assertSafeKeySegment("courseSlug", input.courseSlug);
  assertSafeKeySegment("skillCode", input.skillCode);
  assertSafeKeySegment("exerciseSlug", input.exerciseSlug);
  assertAllowedImageMimeType(input.mimeType);

  const { courseSlug, skillCode, exerciseSlug, mimeType } = input;
  const fileName = `${crypto.randomUUID()}.${imageExtensionForMimeType(mimeType)}`;

  return `courses/${courseSlug}/${skillCode}/${exerciseSlug}/images/${fileName}` as MediaObjectKey;
}

