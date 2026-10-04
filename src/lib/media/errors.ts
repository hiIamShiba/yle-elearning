/**
 * Two error classes, split by audience rather than by cause, and the two stock messages that
 * pair with them.
 *
 * `specs/r2-audio-access.md` section 9 requires that a teacher sees a precise, actionable
 * reason ("that file was 14 MB") while a student sees one generic "not available". The caller
 * decides the copy, so it needs a type that tells the two situations apart; neither distinction
 * belongs inside the validation helpers themselves.
 *
 * The two generic messages live here rather than in `actions.ts` for a mechanical reason worth
 * knowing before moving them: a file with `"use server"` at the top may only export async
 * functions. SWC rejects every other export with "Only async functions are allowed to be exported
 * in a 'use server' file", so a message constant defined there breaks `next build`. This module
 * is the import-free home the classes already established.
 *
 * `name` is set explicitly because it is what a stack trace shows and what log formatting
 * prints. A trace reading "Error:" instead of "MediaAuthorizationError" loses exactly the
 * distinction the class exists to make.
 */
export class MediaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaValidationError";
  }
}

/**
 * Thrown when the caller is not entitled to the object, never when the object is malformed.
 *
 * Nothing in the validation modules throws this: an authorization failure is decided by role and
 * by RLS, not by an allowlist. It exists here so that the entry points have one place to import
 * both error types from.
 */
export class MediaAuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaAuthorizationError";
  }
}

/**
 * The one string every non-entitled caller gets from playback, whatever the real reason was.
 *
 * Three different situations reach it: no such asset, an upload that never completed, and an asset
 * belonging to an unpublished exercise. They must be indistinguishable, because a caller who can
 * tell them apart can enumerate ids and learn which exercises exist in draft -- and, through the
 * policy's chain, which drafts carry audio at all. That is the whole reason it is one exported
 * constant rather than a string written at each of the three sites: two of the three would read
 * differently within a week, and the difference is invisible until it is used.
 *
 * It also names nothing. No id, no state, no reason, because every one of those is the answer.
 */
export const MEDIA_NOT_AVAILABLE = "This recording is not available.";

/**
 * What an infrastructure failure says, as distinct from a refusal.
 *
 * Spec section 9 requires R2 being unreachable to read as "try again" rather than as a rejection:
 * a teacher shown "this file was rejected" when the bucket was down concludes their audio is bad
 * and re-records it. It is also the only path that must not echo the underlying error, whose text
 * is an SDK or driver message that names hosts and credentials-adjacent detail and tells the
 * teacher nothing they can act on.
 */
export const MEDIA_TEMPORARILY_UNAVAILABLE =
  "The audio store could not be reached. Please try again.";
