import { MediaValidationError } from "@/lib/media/errors";
import { extensionForMimeType, type AllowedAudioMimeType } from "@/lib/media/mime";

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
 * The two segments that are traversal itself, rejected by name as well as by shape.
 */
const TRAVERSAL_SEGMENTS = new Set([".", ".."]);

/**
 * `true` when `value` is safe to use as one `/`-separated segment of an object key.
 *
 * The pattern is the decision; the last two checks restate rules it already implies, since no
 * value the pattern accepts is `.`, `..` or contains `%`. They are written out anyway so that a
 * future loosening of the pattern has to confront traversal and percent-encoding deliberately
 * instead of inheriting them by accident. That matters most for `..`: the obvious "tighter"
 * alternative to this function is a rejection of any value containing `..`, and that version
 * breaks legitimate slugs while still missing `a/../b`.
 */
export function isSafeKeySegment(value: string): boolean {
  return SAFE_KEY_SEGMENT.test(value) && !TRAVERSAL_SEGMENTS.has(value) && !value.includes("%");
}

/**
 * Names the offending field, because a teacher who mistyped a slug cannot tell which of the three
 * was the problem from the value alone, and this message is the only feedback they get before the
 * upload fails. The rules it lists are the rules `isSafeKeySegment` applies, so the copy and the
 * check cannot drift apart the way a second, separately written list would.
 */
function assertSafeKeySegment(field: "courseSlug" | "skillCode" | "exerciseSlug", value: string): void {
  if (isSafeKeySegment(value)) return;

  throw new MediaValidationError(
    `"${value}" cannot be used as the ${field} in a media object key. Use letters, digits, dots, ` +
      `underscores or dashes, starting with a letter or digit and at most 64 characters long.`,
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
 * All three segments are validated before any part of the key is assembled, so an unsafe value
 * cannot produce a partial key that a later refactor might return.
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

  const { courseSlug, skillCode, exerciseSlug, mimeType } = input;
  const fileName = `${crypto.randomUUID()}.${extensionForMimeType(mimeType)}`;

  return `courses/${courseSlug}/${skillCode}/${exerciseSlug}/audio/${fileName}` as MediaObjectKey;
}
