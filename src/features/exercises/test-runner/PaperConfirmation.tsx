"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

export function PaperConfirmation({
  mode,
  unanswered,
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
  locking?: boolean;
  lockError?: string | null;
  submitting?: boolean;
  submitError?: string | null;
  onRetryLock?: () => void;
  onReturn?: () => void;
  onSubmit: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [mode]);

  const isLockedOnly = mode === "listening_locked" || mode === "reading_expired";
  const heading =
    mode === "listening_locked"
      ? "The recording has ended"
      : mode === "reading_expired"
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
    <section className="mx-auto my-8 max-w-xl space-y-5 rounded-lg border border-[#D5D5D5] bg-white p-6 text-[#1A1A1A] shadow-xs sm:p-8">
      <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-bold outline-none">
        {heading}
      </h2>

      {unanswered > 0 && (
        <p
          role="alert"
          className="rounded-md border border-amber-600 bg-amber-50 p-4 text-sm font-medium text-amber-950"
        >
          {warningCopy}
        </p>
      )}

      {unanswered === 0 && (
        <p className="text-sm text-[#4A4A4A]">
          All questions have been answered. Submit your test to see your score.
        </p>
      )}

      {locking && (
        <p role="status" className="text-sm text-[#4A4A4A]">
          Saving your final answers…
        </p>
      )}

      {lockError && (
        <div role="alert" className="space-y-3 rounded-md border border-red-600 bg-red-50 p-4 text-sm text-red-900">
          <p>{lockError}</p>
          {onRetryLock && (
            <Button type="button" variant="outline" className="min-h-11" onClick={onRetryLock}>
              Retry saving final answers
            </Button>
          )}
        </div>
      )}

      {submitError && (
        <p role="alert" className="rounded-md border border-red-600 bg-red-50 p-4 text-sm text-red-900">
          {submitError}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        {!isLockedOnly && onReturn && (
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
          className="min-h-11 bg-[#007E86] text-white hover:bg-[#006970]"
          disabled={locking || Boolean(lockError) || submitting}
          onClick={onSubmit}
        >
          {submitting ? "Submitting…" : "Submit test"}
        </Button>
      </div>
    </section>
  );
}
