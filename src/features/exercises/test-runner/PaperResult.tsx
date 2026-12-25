"use client";

import { useEffect, useRef } from "react";
import { PendingLink as Link } from "@/components/pending-link";
import type { PartScoreSummary } from "@/features/exercises/listening/types";
import type { FinalizedTimedTestResult } from "@/features/exercises/test-runner/types";

export function PaperResult({
  result,
  partScores,
  previousReviewHref,
  backHref = "/dashboard",
}: {
  result: FinalizedTimedTestResult;
  partScores?: readonly PartScoreSummary[];
  previousReviewHref?: string;
  backHref?: string;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const rows = partScores ?? result.partScores ?? [];

  return (
    <section className="mx-auto my-8 max-w-2xl space-y-6 rounded-lg border border-[#D5D5D5] bg-white p-6 text-[#1A1A1A] shadow-xs sm:p-8">
      <div className="space-y-2">
        <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-bold outline-none">
          You’ve finished the test
        </h2>
        <p className="text-sm text-[#4A4A4A]">
          Your answers have been submitted and graded.
        </p>
      </div>

      <div className="rounded-lg border border-[#D5D5D5] bg-[#F7FAFA] p-5 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#4A4A4A]">Total score</p>
        <p className="mt-1 text-4xl font-bold text-[#007E86]" data-testid="paper-total-score">
          {result.score}/{result.maxScore}
        </p>
        <p className="mt-1 text-xs text-[#4A4A4A]">
          Answered: {result.answeredCount} · Unanswered: {result.unansweredCount}
        </p>
      </div>

      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#D5D5D5] text-xs uppercase tracking-wide text-[#4A4A4A]">
                <th className="py-2 pr-4 font-semibold">Part</th>
                <th className="py-2 text-right font-semibold">Score</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((part) => (
                <tr key={part.partId} className="border-b border-[#EFEFEF] last:border-b-0">
                  <td className="py-3 pr-4 font-medium">Part {part.position}</td>
                  <td
                    className="py-3 text-right font-semibold tabular-nums"
                    data-testid={`part-score-${part.position}`}
                  >
                    {part.correct}/{part.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <Link
          href={previousReviewHref ?? `/history/${result.attemptId}`}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-[#007E86] px-5 text-sm font-semibold text-white hover:bg-[#006970]"
        >
          View detailed result
        </Link>
        <Link
          href={backHref}
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-[#D5D5D5] bg-white px-5 text-sm font-medium text-[#1A1A1A] hover:bg-[#F7FAFA]"
        >
          Back to dashboard
        </Link>
      </div>
    </section>
  );
}
