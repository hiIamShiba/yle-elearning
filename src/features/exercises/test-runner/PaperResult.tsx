import { PendingLink as Link } from "@/components/pending-link";
import { Button } from "@/components/ui/button";
import type { FinalizedTimedTestResult } from "@/features/exercises/test-runner/types";

export function PaperResult({ title, rows, result, onRetry }: {
  title: string;
  rows: readonly { part: number; correct: number; total: number }[] | null;
  result: FinalizedTimedTestResult;
  onRetry: () => void;
}) {
  return (
    <section className="mx-auto max-w-xl space-y-6 rounded-xl border bg-card p-5 sm:p-8">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">{title}</p>
        <h1 className="text-2xl font-semibold">You’ve finished the test</h1>
      </div>
      <table className="w-full text-left tabular-nums">
        <caption className="sr-only">Correct answers by part</caption>
        <tbody>
          {rows?.map(({ part, correct, total }) => (
            <tr key={part} className="border-b">
              <th scope="row" className="py-3 font-medium">Part {part}</th>
              <td className="text-right">{correct} / {total}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="text-xl font-bold">
            <th scope="row" className="pt-4">Total</th>
            <td className="pt-4 text-right">{result.score} / {result.maxScore}</td>
          </tr>
        </tfoot>
      </table>
      <p className="text-sm text-muted-foreground">Answered: {result.answeredCount} · Unanswered: {result.unansweredCount}</p>
      <div className="flex flex-wrap items-center gap-5">
        <Link href={`/history/${result.attemptId}`} className="text-primary underline underline-offset-4">View latest result</Link>
        <Button type="button" variant="outline" onClick={onRetry}>Start a new test</Button>
      </div>
    </section>
  );
}
