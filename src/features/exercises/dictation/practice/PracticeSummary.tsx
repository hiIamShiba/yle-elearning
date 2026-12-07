import { PendingLink } from "@/components/pending-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { PracticeResult } from "@/features/exercises/dictation/practice/types";

export function PracticeSummary({ result, showHistoryLink = false, canReview = true, onPracticeAgain }: {
  result: PracticeResult; showHistoryLink?: boolean; canReview?: boolean; onPracticeAgain?: () => void;
}) {
  const accuracy = Math.round(100 * result.firstCheckMatches / result.total);
  const afterReplay = result.items.filter((item) => item.outcome === "later-correction" && item.correctedAfterReplay).length;
  const counts = [
    ["First-check matches", result.firstCheckMatches],
    ["Later corrections", result.laterCorrections],
    ["Revealed", result.revealed],
    ["Unresolved", result.unresolved],
  ] as const;

  return (
    <section className="space-y-5 rounded-xl border bg-card p-4 sm:p-6" aria-label="Practice summary">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{result.reviewAttemptId ? "Review complete" : "Practice complete"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          First-check sentence accuracy: {accuracy}% ({result.firstCheckMatches} of {result.total} sentences)
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-y py-4 sm:grid-cols-4">
        {counts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            {label === "Later corrections" && afterReplay > 0 ? (
              <dd className="text-xs text-muted-foreground">{afterReplay} after replay</dd>
            ) : null}
          </div>
        ))}
      </dl>
      <p className="flex gap-2 text-sm text-muted-foreground">
        <Icon name="book" className="size-4" />
        {result.transcriptOpenedAt
          ? `Transcript opened${result.transcriptOpenedBeforeFirstCheck === null ? "" : result.transcriptOpenedBeforeFirstCheck ? " before the first check" : " after the first check"}`
          : "Transcript unopened"}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {canReview && result.firstCheckMatches < result.total ? (
          onPracticeAgain ? <Button type="button" onClick={onPracticeAgain}>Practise these again</Button> : (
            <PendingLink href={`/learn/exercises/${result.exerciseId}?review=${result.attemptId}`} prefetch={false} className={buttonVariants()}>
              Practise these again
            </PendingLink>
          )
        ) : null}
        {showHistoryLink ? (
          <PendingLink href={`/history/${result.attemptId}`} className={buttonVariants({ variant: "outline" })}>
            {result.reviewAttemptId ? "View original result" : "View saved result"}
          </PendingLink>
        ) : null}
      </div>
    </section>
  );
}
