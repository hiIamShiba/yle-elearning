import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { RetryDictationLink } from "@/features/exercises/dictation/RetryDictationLink";
import { actionClass, formatAttemptDate, PageHeading } from "@/features/learning/components";
import { attemptPercentage } from "@/features/learning/progress";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const structuredFeedbackSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("exact_option"),
    selectedOptionId: z.string().nullable(),
    correctOptionId: z.string(),
    explanation: z.string().nullable().optional(),
  }),
  z.object({
    mode: z.literal("normalized_text"),
    responseText: z.string(),
    acceptedAnswers: z.array(z.string()),
    explanation: z.string().nullable().optional(),
  }),
  z.object({
    mode: z.literal("self_check"),
    responseText: z.string(),
    modelAnswers: z.array(z.string()),
    rubric: z.string().nullable().optional(),
  }),
]);

export default async function AttemptPage({ params }: PageProps<"/history/[attemptId]">) {
  const user = await requireAuth();
  const { attemptId } = await params;
  if (!z.uuid().safeParse(attemptId).success) notFound();
  const db = await getSupabaseServerClient();
  const { data: attempt, error } = await db
    .from("attempts")
    .select("id, assignment_id, exercise_id, started_at, submitted_at, score, max_score")
    .eq("id", attemptId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error || !attempt) notFound();

  const [{ data: exercise }, answersResult] = await Promise.all([
    db.from("exercises").select("title, is_published, exercise_type").eq("id", attempt.exercise_id).maybeSingle(),
    // Graded feedback is already saved for this owner. Never read the live answer key.
    db
      .from("attempt_answers")
      .select("id, exercise_item_id, response, is_correct, score, answered_at, feedback")
      .eq("attempt_id", attempt.id)
      .order("answered_at")
      .order("id"),
  ]);
  if (answersResult.error) throw new Error("Your saved answers could not be loaded. Please try again.");

  const percentage = attemptPercentage(attempt);
  const retryHref = attempt.assignment_id
    ? `/assignments/${attempt.assignment_id}`
    : `/learn/exercises/${attempt.exercise_id}`;
  const isDictation = !exercise || exercise.exercise_type === "dictation";

  return (
    <>
      <Link href="/history" className="mb-6 inline-block text-sm text-primary hover:underline">
        ← Attempt history
      </Link>
      <PageHeading eyebrow="Saved result" title={exercise?.title ?? "Past exercise"}>
        <p>{formatAttemptDate(attempt.submitted_at ?? attempt.started_at)}</p>
      </PageHeading>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-5 rounded-xl border bg-card p-7">
        <div>
          <p className="text-sm text-muted-foreground">
            {attempt.submitted_at ? "Overall accuracy" : "Attempt in progress"}
          </p>
          <p className="mt-2 text-4xl font-semibold">
            {percentage === null ? "—" : `${percentage}%`}
          </p>
        </div>
        {exercise?.is_published &&
          (isDictation ? (
            <RetryDictationLink className={actionClass} href={retryHref}>
              Practice again
            </RetryDictationLink>
          ) : (
            <Link className={actionClass} href={retryHref}>
              Practice again
            </Link>
          ))}
      </div>
      <h2 className="mb-5 text-xl font-semibold">Your answers</h2>
      <div className="space-y-4">
        {answersResult.data?.map((answer, index) => {
          if (isDictation) {
            const response = z.object({ text: z.string() }).safeParse(answer.response);
            const feedback = z
              .array(
                z.object({
                  type: z.enum(["correct", "missing", "extra", "substituted"]),
                  expected: z.string().optional(),
                  response: z.string().optional(),
                }),
              )
              .safeParse(answer.feedback);
            return (
              <article key={answer.id} className="rounded-xl border bg-card p-6">
                <div className="mb-3 flex justify-between gap-4">
                  <h3 className="font-medium">Answer {index + 1}</h3>
                  <span className="text-sm text-muted-foreground">
                    {answer.score === null ? "Not graded" : `${Math.round(answer.score * 100)}% accuracy`}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-sm leading-6">
                  {response.success ? response.data.text || "No response" : "Response unavailable"}
                </p>
                {attempt.submitted_at && feedback.success && (
                  <ul className="mt-4 flex flex-wrap gap-2 text-xs" aria-label="Saved word feedback">
                    {feedback.data.map((entry, wordIndex) => (
                      <li className="rounded-md bg-muted px-2 py-1" key={wordIndex}>
                        {entry.type === "correct"
                          ? entry.expected
                          : entry.type === "missing"
                            ? `Missing: ${entry.expected}`
                            : entry.type === "extra"
                              ? `Extra: ${entry.response}`
                              : `${entry.response} → ${entry.expected}`}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            );
          }

          const structuredResponse = z
            .object({ optionId: z.string().optional(), text: z.string().optional() })
            .safeParse(answer.response);
          const structuredFeedback = structuredFeedbackSchema.safeParse(answer.feedback);
          const displayResponse = structuredResponse.success
            ? structuredResponse.data.text || structuredResponse.data.optionId || "No response"
            : "Response unavailable";
          const verdictLabel =
            answer.is_correct === true
              ? "Correct"
              : answer.is_correct === false
                ? "Incorrect"
                : "Self-check";

          return (
            <article key={answer.id} className="rounded-xl border bg-card p-6 space-y-2">
              <div className="flex justify-between gap-4">
                <h3 className="font-medium">Item {index + 1}</h3>
                <span className="text-sm text-muted-foreground">{verdictLabel}</span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-6">Your response: {displayResponse}</p>
              {attempt.submitted_at && structuredFeedback.success && (
                <div className="text-xs text-muted-foreground space-y-1">
                  {structuredFeedback.data.mode === "exact_option" && (
                    <p>
                      Expected option: {structuredFeedback.data.correctOptionId}
                      {structuredFeedback.data.explanation ? ` — ${structuredFeedback.data.explanation}` : ""}
                    </p>
                  )}
                  {structuredFeedback.data.mode === "normalized_text" && (
                    <p>
                      Accepted: {structuredFeedback.data.acceptedAnswers.join(" / ")}
                      {structuredFeedback.data.explanation ? ` — ${structuredFeedback.data.explanation}` : ""}
                    </p>
                  )}
                  {structuredFeedback.data.mode === "self_check" &&
                    structuredFeedback.data.modelAnswers.length > 0 && (
                      <p>Model answers: {structuredFeedback.data.modelAnswers.join(" / ")}</p>
                    )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
