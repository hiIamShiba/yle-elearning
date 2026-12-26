"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function PaperConfirmation({
  mode,
  unanswered,
  checkingDeadline = false,
  status,
  locking = false,
  lockError = null,
  submitting = false,
  submitError = null,
  onRetryLock,
  onReturn,
  onSubmit,
}: {
  mode: "listening_locked" | "reading_editable" | "reading_expired";
  unanswered: number;
  checkingDeadline?: boolean;
  status?: ReactNode;
  locking?: boolean;
  lockError?: string | null;
  submitting?: boolean;
  submitError?: string | null;
  onRetryLock?: () => void;
  onReturn?: () => void;
  onSubmit: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const locked = mode !== "reading_editable" || checkingDeadline;

  useEffect(() => {
    headingRef.current?.focus();
  }, [mode, checkingDeadline]);

  const heading =
    mode === "listening_locked"
      ? "The recording has ended"
      : locked
        ? "Time is up"
        : "Submit your test?";

  const warningCopy =
    mode === "listening_locked"
      ? `The recording has ended. You have ${unanswered} unanswered ${unanswered === 1 ? "question" : "questions"}. You can submit your answers now.`
      : `You have ${unanswered} unanswered ${unanswered === 1 ? "question" : "questions"}. ${
          mode === "reading_expired"
            ? "You can submit your answers now."
            : "You can return to the test or submit now."
        }`;

  return (
    <section className="mx-auto my-8 max-w-xl space-y-5 rounded-lg border bg-card p-5 text-card-foreground shadow-xs sm:p-8">
      <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-bold outline-none">
        {heading}
      </h2>

      {!checkingDeadline && unanswered > 0 && (
        <p
          role="alert"
          className="rounded-md border border-amber-600 bg-amber-50 p-4 text-sm font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100"
        >
          {warningCopy}
        </p>
      )}

      {!checkingDeadline && unanswered === 0 && mode === "listening_locked" && (
        <p className="text-sm text-muted-foreground">
          All questions have been answered. Submit your test to see your score.
        </p>
      )}

      {status}

      {locking && (
        <p role="status" className="text-sm text-muted-foreground">
          Saving your final answers…
        </p>
      )}

      {lockError && (
        <div role="alert" className="space-y-3 rounded-md border border-destructive/60 bg-destructive/10 p-4 text-sm text-destructive">
          <p>{lockError}</p>
          {onRetryLock && (
            <Button type="button" variant="outline" className="min-h-11" onClick={onRetryLock}>
              Retry saving final answers
            </Button>
          )}
        </div>
      )}

      {submitError && (
        <p role="alert" className="rounded-md border border-destructive/60 bg-destructive/10 p-4 text-sm text-destructive">
          {submitError}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        {!locked && onReturn && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={submitting}
            onClick={onReturn}
          >
            Return to test
          </Button>
        )}
        <Button
          type="button"
          className="min-h-11"
          disabled={locking || Boolean(lockError) || submitting || checkingDeadline}
          onClick={onSubmit}
        >
          {submitting ? "Submitting…" : "Submit test"}
        </Button>
      </div>
    </section>
  );
}
