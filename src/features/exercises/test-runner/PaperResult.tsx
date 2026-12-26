import { PendingLink as Link } from "@/components/pending-link";
import { Button } from "@/components/ui/button";
import type { ReadingPaperModel } from "@/features/exercises/reading/types";
import type { FinalizedTimedTestResult } from "@/features/exercises/test-runner/types";

export function groupReadingScores(model: ReadingPaperModel, result: FinalizedTimedTestResult) {
  const grades = new Map(result.items.map((item) => [item.exerciseItemId, item.isCorrect]));
  if (grades.size !== model.totalQuestions || result.maxScore !== model.totalQuestions) return null;
  const rows = model.parts.map((part) => ({
    part: part.position,
    correct: part.items.filter((item) => grades.get(item.itemId)).length,
    total: part.items.length,
  }));
  if (model.parts.some((part) => part.items.some((item) => !grades.has(item.itemId))) ||
      rows.reduce((sum, row) => sum + row.correct, 0) !== result.score) return null;
  return rows;
}

export function PaperResult({ model, result, onRetry }: {
  model: ReadingPaperModel;
  result: FinalizedTimedTestResult;
  onRetry: () => void;
}) {
  const rows = groupReadingScores(model, result);
  return (
    <section className="mx-auto max-w-xl space-y-6 rounded-xl border bg-card p-5 sm:p-8">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">{model.title}</p>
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
