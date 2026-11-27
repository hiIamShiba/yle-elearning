import { MediaValidationError } from "@/lib/media/errors";
import { MAX_IMAGE_UPLOAD_BYTES, MAX_UPLOAD_BYTES } from "@/lib/media/limits";

/**
 * The only MIME types this application will store.
 *
 * A closed allowlist rather than a pattern: the extension is derived from this value and ends up
 * in an R2 object key, so anything looser than an exact list turns a client-supplied string into
 * part of a storage path. Transcoding is a non-goal, so there is no reason to widen it later
 * without a deliberate decision.
 *
 * `audio/mpeg` and `audio/mp3` are both listed because browsers disagree about which one a `.mp3`
 * reports, and rejecting the wrong one would block a legitimate upload for no security gain.
 */
export const ALLOWED_AUDIO_MIME_TYPES = ["audio/mpeg", "audio/mp3", "audio/wav"] as const;

export type AllowedAudioMimeType = (typeof ALLOWED_AUDIO_MIME_TYPES)[number];

/**
 * The guard every caller uses to narrow an untrusted string.
 *
 * `includes` is applied to the tuple itself rather than to a second list written out here. Two
 * copies of an allowlist drift the moment one of them is edited, and the drifted copy is the one
 * that decides whether a file is stored. The cast is only widening the element type for
 * `includes`, which accepts a `string` and answers a boolean -- it cannot make the check looser,
 * because the comparison itself is unchanged.
 */
export function isAllowedAudioMimeType(value: string): value is AllowedAudioMimeType {
  return (ALLOWED_AUDIO_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Extension per allowed type. The keys are exhaustive over `AllowedAudioMimeType`, so adding a
 * fourth allowed type without deciding its extension is a type error here rather than a lookup
 * that quietly returns `undefined` and ends up in an object key.
 */
const EXTENSION_BY_MIME_TYPE = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
} as const satisfies Record<AllowedAudioMimeType, "mp3" | "wav">;

/**
 * Maps an allowed MIME type to the file extension used in the object key.
 *
 * The extension comes from the validated type, never from the client's filename: a filename is
 * attacker-controlled text and the extension is the last thing standing between it and the key
 * (see `specs/r2-audio-access.md` section 2).
 */
export function extensionForMimeType(mimeType: AllowedAudioMimeType): "mp3" | "wav" {
  return EXTENSION_BY_MIME_TYPE[mimeType];
}

/** The cap in the unit the message uses: `10 * 1024 * 1024` bytes is what a teacher reads as 10 MB. */
const MAX_UPLOAD_MB = MAX_UPLOAD_BYTES / (1024 * 1024);

/**
 * Rejects a declared size that could not describe a real file, or that exceeds the cap.
 *
 * `Number.isInteger` is checked before the bound on purpose. A negative or fractional byte count
 * is nonsense rather than a rounding case -- `file.size` is always a whole number, so anything
 * else means the caller is not reporting a real file -- and `NaN > MAX_UPLOAD_BYTES` is `false`,
 * so a bound check on its own would wave `NaN` straight through.
 *
 * The cap is enforced twice: here against the declared size at signing time, and again at
 * finalize time against the length R2 reports. The declared value is client input, so passing
 * here only means the request was worth signing, not that the object will be accepted.
 */
export function assertUploadSizeWithinLimit(sizeBytes: number): void {
  if (!Number.isInteger(sizeBytes) || sizeBytes < 0) {
    throw new MediaValidationError(
      `Upload size must be a whole number of bytes, received ${sizeBytes}.`,
    );
  }

  if (sizeBytes > MAX_UPLOAD_BYTES) {
    throw new MediaValidationError(
      `Audio files must be ${MAX_UPLOAD_MB} MB or smaller (${MAX_UPLOAD_BYTES} bytes).`,
    );
  }
}

/**
 * C0, DEL and C1: the ranges that break log records, terminals and C-based readers.
 *
 * Mapped to a `\uXXXX` escape rather than deleted, because deleting is how `audio/mp<LF>eg` would
 * come back as `audio/mpeg` -- a message that fabricates an allowed type and sends the teacher
 * looking in the wrong place.
 */
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/g;

/**
 * How much of a rejected MIME type is quoted back.
 *
 * Fifty characters is comfortably more than the longest parameterised type a browser actually
 * reports (`audio/mpeg; codecs="a b c"` is 27), so nothing a teacher plausibly sent gets cut, and
 * short enough that a pasted paragraph cannot push the accepted-types list -- the part that
 * actually fixes the upload -- out of view.
 */
const MIME_TYPE_ECHO_LIMIT = 50;

/**
 * The rejected type, escaped and bounded, for a message that reaches both a teacher and a log.
 *
 * The value is caller-supplied, so it is treated as text to quote rather than as a string to trust:
 * every control character becomes an escape, and anything past the limit is cut with a visible
 * mark so a truncated value is not read as the whole one. Quotes around it are kept by the caller,
 * where they do the second half of that job -- a trailing space in the input is invisible
 * otherwise.
 */
function echoOfMimeType(value: string): string {
  const escaped = value.replace(
    CONTROL_CHARACTERS,
    (character) => `\\u${(character.codePointAt(0) ?? 0).toString(16).padStart(4, "0")}`,
  );

  return escaped.length > MIME_TYPE_ECHO_LIMIT
    ? `${escaped.slice(0, MIME_TYPE_ECHO_LIMIT)}…`
    : escaped;
}

/**
 * Rejects anything outside the allowlist, naming both the offending value and the accepted types.
 *
 * The comparison is exact, so a parameterised type such as `audio/mpeg; charset=binary` is
 * rejected along with everything else. That is deliberate: normalising first would accept a
 * string the presigner later has to match byte for byte, and the resulting failure surfaces to
 * the teacher as an opaque signature error instead of a clear "wrong file type".
 *
 * The value is quoted back because this is teacher-facing copy -- knowing which type the browser
 * actually reported is the first step in fixing an upload -- but only as far as `echoOfMimeType`
 * makes safe: this message is also logged, and an unbounded caller-supplied string in a log line
 * is a record-splitting and terminal-escape hazard, not a diagnostic.
 */
export function assertAllowedAudioMimeType(value: string): void {
  if (isAllowedAudioMimeType(value)) return;

  throw new MediaValidationError(
    `"${echoOfMimeType(value)}" is not an accepted audio type. ` +
      `Use one of: ${ALLOWED_AUDIO_MIME_TYPES.join(", ")}. ` +
      `Parameters such as "; charset=" are not accepted.`,
  );
}

/** Closed allowlist for private exercise images (kept separate from audio MIME validation). */
export const ALLOWED_IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export function isAllowedImageMimeType(value: string): value is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(value);
}

const IMAGE_EXTENSION_BY_MIME_TYPE = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
} as const satisfies Record<AllowedImageMimeType, "png" | "jpg" | "webp">;

export function imageExtensionForMimeType(mimeType: AllowedImageMimeType): "png" | "jpg" | "webp" {
  return IMAGE_EXTENSION_BY_MIME_TYPE[mimeType];
}

const MAX_IMAGE_UPLOAD_MB = MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024);

export function assertImageUploadSizeWithinLimit(sizeBytes: number): void {
  if (!Number.isInteger(sizeBytes) || sizeBytes < 0) {
    throw new MediaValidationError(
      `Upload size must be a whole number of bytes, received ${sizeBytes}.`,
    );
  }

  if (sizeBytes > MAX_IMAGE_UPLOAD_BYTES) {
    throw new MediaValidationError(
      `Image files must be ${MAX_IMAGE_UPLOAD_MB} MB or smaller (${MAX_IMAGE_UPLOAD_BYTES} bytes).`,
    );
  }
}

export function assertAllowedImageMimeType(value: string): void {
  if (isAllowedImageMimeType(value)) return;

  throw new MediaValidationError(
    `"${echoOfMimeType(value)}" is not an accepted image type. ` +
      `Use one of: ${ALLOWED_IMAGE_MIME_TYPES.join(", ")}. ` +
      `Parameters such as "; charset=" are not accepted.`,
  );
}

