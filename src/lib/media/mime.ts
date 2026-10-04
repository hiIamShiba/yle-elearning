import { MediaValidationError } from "@/lib/media/errors";
import { MAX_UPLOAD_BYTES } from "@/lib/media/limits";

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
 * Rejects anything outside the allowlist, naming both the offending value and the accepted types.
 *
 * The comparison is exact, so a parameterised type such as `audio/mpeg; charset=binary` is
 * rejected along with everything else. That is deliberate: normalising first would accept a
 * string the presigner later has to match byte for byte, and the resulting failure surfaces to
 * the teacher as an opaque signature error instead of a clear "wrong file type".
 *
 * The value is echoed back because this is teacher-facing copy -- knowing which type the browser
 * actually reported is the first step in fixing the upload.
 */
export function assertAllowedAudioMimeType(value: string): void {
  if (isAllowedAudioMimeType(value)) return;

  throw new MediaValidationError(
    `"${value}" is not an accepted audio type. Use one of: ${ALLOWED_AUDIO_MIME_TYPES.join(", ")}. ` +
      `Parameters such as "; charset=" are not accepted.`,
  );
}