/**
 * Two error classes, split by audience rather than by cause.
 *
 * `specs/r2-audio-access.md` section 9 requires that a teacher sees a precise, actionable
 * reason ("that file was 14 MB") while a student sees one generic "not available". The caller
 * decides the copy, so it needs a type that tells the two situations apart; neither distinction
 * belongs inside the validation helpers themselves.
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