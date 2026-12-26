import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function PaperConfirmation({
  unanswered,
  expired,
  checkingDeadline,
  status,
  submitting,
  onReturn,
  onSubmit,
}: {
  unanswered: number;
  expired: boolean;
  checkingDeadline: boolean;
  status: ReactNode;
  submitting: boolean;
  onReturn: () => void;
  onSubmit: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const locked = expired || checkingDeadline;
  useEffect(() => {
    heading.current?.focus();
  }, [locked]);

  return (
    <section className="mx-auto my-8 max-w-xl space-y-5 rounded-lg border bg-card p-5 sm:p-8">
      <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold">
        {locked ? "Time is up" : "Submit your test?"}
      </h2>
      {!checkingDeadline && unanswered > 0 && (
        <p role="alert" className="rounded-md border border-amber-600 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          You have {unanswered} unanswered {unanswered === 1 ? "question" : "questions"}.
          {expired ? " You can submit your answers now." : " You can return to the test or submit now."}
        </p>
      )}
      {status}
      <div className="flex flex-wrap gap-3">
        {!locked && (
          <Button type="button" variant="outline" className="min-h-11" disabled={submitting} onClick={onReturn}>
            Return to test
          </Button>
        )}
        <Button type="button" className="min-h-11" disabled={submitting || checkingDeadline} onClick={onSubmit}>
          {submitting ? "Submitting…" : "Submit test"}
        </Button>
      </div>
    </section>
  );
}
