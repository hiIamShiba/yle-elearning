"use client";

import { useEffect, useRef } from "react";
import { PendingLink as Link } from "@/components/pending-link";
import { Button } from "@/components/ui/button";
import type { PartScoreSummary } from "@/features/exercises/listening/types";
import type { FinalizedTimedTestResult } from "@/features/exercises/test-runner/types";

export function PaperResult({
  title,
  rows,
  partScores,
  result,
  previousReviewHref,
  backHref = "/dashboard",
  onRetry,
}: {
  title?: string;
  rows?: readonly { part: number; correct: number; total: number }[] | null;
  partScores?: readonly PartScoreSummary[];
  result: FinalizedTimedTestResult;
  previousReviewHref?: string;
  backHref?: string;
  onRetry?: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const normalizedRows =
    rows !== undefined
      ? rows
      : (partScores ?? result.partScores ?? []).map((part) => ({
          part: part.position,
          correct: part.correct,
          total: part.total,
        }));

  return (
    <section className="mx-auto my-8 max-w-xl space-y-6 rounded-xl border bg-card p-5 text-card-foreground sm:p-8">
      <div className="space-y-1">
        {title && <p className="text-sm text-muted-foreground">{title}</p>}
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold outline-none">
          You’ve finished the test
        </h1>
      </div>
      <table className="w-full text-left tabular-nums">
        <caption className="sr-only">Correct answers by part</caption>
        <tbody>
          {normalizedRows?.map(({ part, correct, total }) => (
            <tr key={part} className="border-b">
              <th scope="row" className="py-3 font-medium">Part {part}</th>
              <td className="text-right" data-testid={`part-score-${part}`}>{correct} / {total}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="text-xl font-bold">
            <th scope="row" className="pt-4">Total</th>
            <td className="pt-4 text-right" data-testid="paper-total-score">
              {result.score} / {result.maxScore}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="text-sm text-muted-foreground">
        Answered: {result.answeredCount} · Unanswered: {result.unansweredCount}
      </p>
      <div className="flex flex-wrap items-center gap-5">
        <Link
          href={previousReviewHref ?? `/history/${result.attemptId}`}
          className="text-primary underline underline-offset-4"
        >
          View latest result
        </Link>
        {onRetry ? (
          <Button type="button" variant="outline" onClick={onRetry}>
            Start a new test
          </Button>
        ) : (
          backHref && (
            <Link
              href={backHref}
              className="inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-accent"
            >
              Back to dashboard
            </Link>
          )
        )}
      </div>
    </section>
  );
}
