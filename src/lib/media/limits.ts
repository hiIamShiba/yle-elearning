/**
 * The Phase 02 media limits.
 *
 * The values and their rationale are specified in `specs/r2-audio-access.md` section 6. Change
 * the spec first: these numbers appear in error copy the teacher reads, in the presigned URL
 * expiry, and in tests, so a change made in only one of those places is a silent regression.
 */

/**
 * 10 MiB, expressed in bytes because that is what both sides of the upload compare: the client
 * declares a `sizeBytes` and R2 reports a content length.
 *
 * The cap is far above a legitimate file -- B1 dictation clips are short, and 10 MiB is about
 * eleven minutes of 128 kbps MP3 -- so it costs a teacher nothing while keeping every upload
 * inside what a single signed PUT carries comfortably. A limit low enough to reject real audio
 * would just move the same file to a different upload path, which is the far more expensive
 * outcome for the person trying to use it.
 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * 5 MiB cap for private exercise images (e.g. Listening Part 1 picture choices).
 */
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Five minutes for a student playback URL.
 *
 * A presigned URL is a bearer token: anyone holding it plays the audio, and it can end up in a
 * proxy log, a shared screenshot, or browser history. It therefore has to expire quickly, but
 * long enough to survive a page load and a `<audio>` element seeking through a clip. The client
 * fetches a fresh URL when it lapses; nothing persists one, so a short TTL costs nothing.
 */
export const PLAYBACK_URL_TTL_SECONDS = 300;

/**
 * Five minutes for an upload URL, on the same reasoning as the playback TTL.
 *
 * The window bounds how long a signed PUT stays usable by someone who was authorized at signing
 * time, and it is generous enough for a teacher on a slow connection. A half-finished upload is
 * recoverable: the asset row is already `pending`, and the teacher can sign a new URL for the
 * same row rather than starting again.
 */
export const UPLOAD_URL_TTL_SECONDS = 300;
