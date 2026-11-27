import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { PLAYBACK_URL_TTL_SECONDS, UPLOAD_URL_TTL_SECONDS } from "@/lib/media/limits";
import type { AllowedAudioMimeType, AllowedImageMimeType } from "@/lib/media/mime";
import type { MediaObjectKey } from "@/lib/media/object-key";
import { getR2BucketName, getR2Client } from "@/lib/r2/client";

/**
 * The only module in the application that talks to Cloudflare R2.
 *
 * `register.ts` is the mirror image: the only module that talks to PostgreSQL. The split is
 * deliberate rather than tidiness. Every file that crosses a system boundary is one a reviewer has
 * to read before trusting a claim about the other one, so making the boundaries small is what makes
 * "authorization happened before this key was signed" checkable by looking at imports instead of by
 * reading every caller. Nothing here imports Supabase; nothing in `register.ts` imports R2.
 *
 * Three properties hold across the module:
 *
 * - Every function that signs or reads takes a `MediaObjectKey`. The brand is what stops a key read
 *   out of a request body — an ordinary `string` — from being signed without a cast, so widening a
 *   parameter here would undo the only enforcement of `buildMediaObjectKey`'s validation.
 * - No function makes an authorization decision, and none logs anything. A presigned URL is a
 *   bearer token: it performs its operation with none of the checks that produced it, so it cannot
 *   appear in a log line, an error message or a stored row.
 *   `src/lib/media/__tests__/r2-boundary.test.ts` checks the import half and the logging half as
 *   source text, because neither a type nor a dependency edge would notice either.
 * - Failures propagate. Nothing here catches an error to turn it into a friendlier value, except
 *   the one place where the absence of an object is genuinely a normal answer (`headObject`).
 */

/**
 * A signed R2 URL and the instant it stops working.
 *
 * `expiresAt` is an ISO 8601 string rather than a `Date` or a number of milliseconds because it
 * crosses to a Client Component unchanged (`createPlaybackUrl` returns it as-is) and crosses a
 * Server Action boundary, where a `Date` arrives as a string anyway. One representation end to end
 * is what stops three callers from each serialising it differently.
 *
 * The pair belongs together because neither half is meaningful alone: a client that learns the
 * expiry can refresh before the request fails, and one that never learns it retries on a 403 and
 * shows the teacher an error that has nothing to do with their file.
 */
export type PresignedUrl = {
  url: string;
  /** ISO 8601 with a `Z` offset, e.g. `2026-10-04T12:34:56.000Z`. */
  expiresAt: string;
};

/**
 * The two facts about a stored object that `finalizeUpload` needs before it will accept them.
 *
 * `contentType` is nullable so "R2 reported no type" stays distinguishable from "R2 reported some
 * other type": finalize compares the value against the type the row was signed with, and an absent
 * header has to fail that comparison rather than be coerced into a match.
 */
export type ObjectHead = {
  sizeBytes: number;
  contentType: string | null;
};

/**
 * The instant a URL signed now with `ttlSeconds` stops working.
 *
 * Callers are expected to evaluate this *before* awaiting the signer. The signature's own expiry is
 * stamped when the signer runs, so a value computed afterwards is a few milliseconds later than the
 * real one and would tell a client its URL is valid past the point R2 rejects it. Small, but the
 * error runs in the one direction that matters — a client told "valid until T" must never arrive at
 * T holding a dead URL — and ordering two lines is cheaper than remembering the caveat everywhere.
 */
function expiryFromNow(ttlSeconds: number): string {
  return new Date(Date.now() + ttlSeconds * 1000).toISOString();
}

/**
 * `true` only for the SDK's own "there is no such object" errors.
 *
 * Matching the error classes rather than `$metadata.httpStatusCode === 404` is the point: a
 * misconfigured bucket name also answers 404 (`NoSuchBucket`) and is precisely the outage that must
 * not be reported as an absent file. `HeadObject` yields `NotFound`; `NoSuchKey` is the spelling
 * the same condition gets from `GetObject`, and is matched as well so a future SDK or R2 change
 * that swaps one for the other does not turn a normal state into a thrown error.
 *
 * The failure mode of this check being wrong is safe in the same direction: a class that fails to
 * match throws instead of returning `null`, so a caller is never told an object is absent when it is
 * not.
 */
function isAbsentObjectError(error: unknown): boolean {
  return error instanceof NotFound || error instanceof NoSuchKey;
}

/**
 * Signs a PUT for `key` that is valid only for `mimeType`.
 *
 * `signableHeaders: new Set(["content-type"])` is the entire point of this function and must not be
 * dropped. Left to itself the AWS presigner signs only `host`, which leaves `content-type` an
 * unsigned header the client is free to set: the signature still verifies, and a PUT of arbitrary
 * bytes announced as `audio/mpeg` lands under a key a teacher chose. That is exactly what the MIME
 * allowlist, the key builder and every validation in this directory exist to prevent, and a
 * presigned URL is the one place the client could otherwise have bypassed all of it. With the
 * header in the signed set, R2 recomputes the signature over the request it actually received and
 * refuses the mismatch.
 *
 * This was probed against the live bucket rather than assumed. A signed PUT came back with
 * `X-Amz-SignedHeaders: content-type;host`; a PUT whose `Content-Type` differed from the signed one
 * was refused with HTTP 403; the matching type returned 200 (`specs/r2-audio-access.md` §12.1).
 *
 * The bytes go from the browser straight to R2 and never through Next.js, so this URL is the whole
 * of the upload's authorization — which is why nothing else is needed to describe the request, and
 * why a signature that does not bind the content type is a defect rather than a looseness.
 *
 * `ContentType` is set on the command for the same reason it is signed: the presigner signs the
 * literal string, so the command is what tells the client which header it has to send. The type is
 * not re-checked here — spec §4.1 puts the allowlist check at the request boundary in `actions.ts`,
 * before any row is written, and by then the caller has proved the value rather than cast it.
 */
export async function presignUploadUrl(
  key: MediaObjectKey,
  mimeType: AllowedAudioMimeType | AllowedImageMimeType,
): Promise<PresignedUrl> {
  const expiresIn = UPLOAD_URL_TTL_SECONDS;
  const expiresAt = expiryFromNow(expiresIn);

  const url = await getSignedUrl(
    getR2Client(),
    new PutObjectCommand({ Bucket: getR2BucketName(), Key: key, ContentType: mimeType }),
    { expiresIn, signableHeaders: new Set(["content-type"]) },
  );

  return { url, expiresAt };
}

/**
 * Signs a GET for `key`.
 *
 * There is no `signableHeaders` set here and the absence is deliberate: a GET carries no request
 * body, so there is no content to bind, and listing `content-type` would only make the presigner
 * expect a header a media player will not send. The TTL comes from `limits.ts`, where it is
 * justified.
 *
 * Nothing here decides who may play the object. Whoever reaches this function can play it until the
 * URL lapses, so the caller has already established that the requester is entitled to hear it —
 * `createPlaybackUrl` proves the asset row visible through RLS, and reads the key with the service
 * role only once it is — which is why the object key is an output of authorization rather than an
 * input to it.
 */
export async function presignDownloadUrl(key: MediaObjectKey): Promise<PresignedUrl> {
  const expiresIn = PLAYBACK_URL_TTL_SECONDS;
  const expiresAt = expiryFromNow(expiresIn);

  const url = await getSignedUrl(
    getR2Client(),
    new GetObjectCommand({ Bucket: getR2BucketName(), Key: key }),
    { expiresIn },
  );

  return { url, expiresAt };
}

/**
 * Reports what R2 holds for `key`, or `null` when it holds nothing.
 *
 * `null` is an expected answer, not a failure: the `media_assets` row is created before the bytes
 * are, so a teacher whose PUT never started, or whose connection dropped partway, leaves exactly
 * this state — which `finalizeUpload` turns into "the upload did not complete" rather than an
 * error the teacher cannot act on.
 *
 * Everything else propagates. A rejected credential, an unreachable endpoint, a throttled request
 * and a misconfigured bucket are not a missing file, and reporting them as one would leave a caller
 * deleting a row whose audio exists, or showing "upload failed" during an outage it should have
 * retried. The two demand opposite responses, so only the SDK's not-found errors are absorbed
 * (see `isAbsentObjectError`).
 */
export async function headObject(key: MediaObjectKey): Promise<ObjectHead | null> {
  try {
    const response = await getR2Client().send(
      new HeadObjectCommand({ Bucket: getR2BucketName(), Key: key }),
    );

    return {
      // A HEAD on an object this pipeline PUT always carries a length, but the field is optional in
      // the S3 model, so the SDK types it as possibly absent and the branch is reachable by type.
      // `0` is the only value `ObjectHead` can hold, and it is the reading that cannot overstate an
      // object: finalize records this number as `size_bytes` and checks it against the cap, so a
      // length that looked absent must not be reported as more than the cap allows. Spec §6 already
      // accepts a zero-byte object as a legitimate `ready` row, so the shape of the answer is not
      // new to the caller.
      sizeBytes: response.ContentLength ?? 0,
      contentType: response.ContentType ?? null,
    };
  } catch (error) {
    if (isAbsentObjectError(error)) return null;
    throw error;
  }
}

/**
 * Removes an object. Server-side test cleanup only.
 *
 * This is the one function here that takes a plain `string`, and the asymmetry with the three above
 * is a decision rather than an oversight. Cleanup works from a listing of what a test run created,
 * so its keys are strings this module never minted; branding the parameter would move a cast into
 * the cleanup path without protecting anything, because the brand's job is to stop a
 * *caller-supplied* key reaching the bucket, and cleanup has no caller to defend against.
 *
 * DELETE is idempotent in S3 — deleting an absent key still succeeds — so cleanup needs no existence
 * check of its own and can run against a bucket a previous, half-finished run already emptied.
 *
 * No Server Action calls this and none should. A reachable delete lets whoever can reach the route
 * destroy audio, which no phase of this spec authorizes; spec §10 issues no DELETE URL to a browser
 * either, and the only reason this exists at all is that a test suite creating real objects in a
 * real bucket has to be able to take them out again.
 */
export async function deleteObject(key: string): Promise<void> {
  await getR2Client().send(new DeleteObjectCommand({ Bucket: getR2BucketName(), Key: key }));
}
