import { notFound } from "next/navigation";
import { z } from "zod";
import { PendingLink as Link } from "@/components/pending-link";
import { RetryDictationLink } from "@/features/exercises/dictation/RetryDictationLink";
import { getPracticeAvailability, loadPracticeResult } from "@/features/exercises/dictation/practice/loader";
import { practiceResponseSchema } from "@/features/exercises/dictation/practice/records";
import { PracticeSummary } from "@/features/exercises/dictation/practice/PracticeSummary";
import { AnswerReview } from "@/features/learning/AnswerReview";
import { actionClass, formatAttemptDate, PageHeading } from "@/features/learning/components";
import { attemptPercentage, isAttemptCompleted } from "@/features/learning/progress";
import { parseReviewContext, reviewMediaIds, type ReviewContext } from "@/features/learning/review-context";
import { loadLegacyReviewContexts } from "@/features/learning/review-context-loader";
import { canLearnerAccessCourse } from "@/lib/auth/course-access";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadVisibleMediaPlayback } from "@/lib/media/playback";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export default async function AttemptPage({ params }: PageProps<"/history/[attemptId]">) {
  const user = await requireAuth();
  const { attemptId } = await params;
  if (!z.uuid().safeParse(attemptId).success) notFound();
  const db = await getSupabaseServerClient();
  const { data: attempt, error } = await db
    .from("attempts")
    .select(
      "id, assignment_id, exercise_id, course_id, started_at, submitted_at, score, max_score, is_completed, review_unlocked, exercise_version, metadata",
    )
    .eq("id", attemptId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error || !attempt) notFound();

  const completed = isAttemptCompleted(attempt);
  const reviewUnlocked = completed && attempt.review_unlocked;
  const admin = getSupabaseAdminClient();
  if (reviewUnlocked && !attempt.assignment_id && z.object({ runner: z.literal("dictation_practice") }).safeParse(attempt.metadata).success) {
    const [result, exercise, available, saved] = await Promise.all([
      loadPracticeResult(attempt.id),
      admin.from("exercises").select("title, content_revision").eq("id", attempt.exercise_id).maybeSingle(),
      getPracticeAvailability([attempt.exercise_id]),
      db.from("dictation_practice_items").select("position, first_response, latest_response, check_count")
        .eq("session_id", attempt.id).order("position"),
    ]);
    if (!result || saved.error || exercise.error) throw new Error("Your saved practice result could not be loaded.");
    function savedText(raw: unknown) {
      const parsed = practiceResponseSchema.safeParse(raw);
      if (!parsed.success) return "No response checked";
      return parsed.data.unheard ? "Couldn’t catch any words" : parsed.data.text;
    }
    return <>
      <Link href="/history" className="mb-6 inline-block text-sm text-primary hover:underline">← Attempt history</Link>
      <PageHeading title={exercise.data?.title ?? "Past dictation"}><p>{formatAttemptDate(attempt.submitted_at ?? attempt.started_at)}</p></PageHeading>
      <PracticeSummary result={result} canReview={available.has(attempt.exercise_id) && exercise.data?.content_revision === attempt.exercise_version} />
      <h2 className="mb-4 mt-8 text-xl font-semibold">Your answers</h2>
      <ol className="divide-y rounded-xl border bg-card">
        {saved.data.map(item => <li key={item.position} className="space-y-2 p-5">
          <h3 className="font-semibold">Sentence {item.position}</h3>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted-foreground">First check</dt><dd className="wrap-anywhere">{savedText(item.first_response)}</dd></div>
            {item.check_count > 1 && <div><dt className="text-muted-foreground">Last check</dt><dd className="wrap-anywhere">{savedText(item.latest_response)}</dd></div>}
          </dl>
        </li>)}
      </ol>
    </>;
  }
  const [{ data: exercise }, answersResult, reviewsResult] = await Promise.all([
    admin
      .from("exercises")
      .select("title, course_id, is_published, exercise_type, content_revision")
      .eq("id", attempt.exercise_id)
      .maybeSingle(),
    db
      .from("attempt_answers")
      .select("id, exercise_item_id, response, is_correct, score, answered_at")
      .eq("attempt_id", attempt.id)
      .order("answered_at")
      .order("id"),
    reviewUnlocked
      ? db.from("attempt_item_reviews").select("exercise_item_id, feedback").eq("attempt_id", attempt.id)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (answersResult.error || reviewsResult.error) {
    throw new Error("Your saved answers could not be loaded. Please try again.");
  }

  const reviewByItem = new Map(
    (reviewsResult.data ?? []).map((row) => [row.exercise_item_id, row.feedback]),
  );
  const answers = (answersResult.data ?? []).map((answer) => ({
    answer,
    feedback: reviewByItem.get(answer.exercise_item_id),
    context: parseReviewContext(reviewByItem.get(answer.exercise_item_id)),
  }));

  if (reviewUnlocked && exercise?.is_published && exercise.content_revision === attempt.exercise_version && answers.some((entry) => !entry.context)) {
    // Current content is only evidence for a legacy result if its revision matches the attempt.
    const legacy = await loadLegacyReviewContexts(admin, attempt.exercise_id, exercise.exercise_type, attempt.id, user.id);
    const { data: currentVersion } = await admin.from("exercises").select("id")
      .eq("id", attempt.exercise_id).eq("content_revision", attempt.exercise_version).eq("is_published", true).maybeSingle();
    if (currentVersion) {
      for (const entry of answers) entry.context ??= legacy.get(entry.answer.exercise_item_id);
    }
  }

  const parts = new Map<string, NonNullable<ReviewContext["part"]>>();
  for (const { context } of answers) {
    if (context?.part && context.partId) parts.set(context.partId, context.part);
  }
  answers.sort((a, b) => (a.context?.position ?? Infinity) - (b.context?.position ?? Infinity));
  const mediaIds = answers.flatMap(({ context }) => context ? reviewMediaIds(context) : []);
  const [media, canPracticeAgain] = await Promise.all([
    mediaIds.length ? loadVisibleMediaPlayback(mediaIds).catch(() => new Map()) : new Map(),
    exercise
      ? canLearnerAccessCourse({ id: user.id, role: "student" }, exercise.course_id, exercise.is_published, admin)
      : false,
  ]);
  const percentage = attemptPercentage(attempt);
  const retryHref = attempt.assignment_id
    ? `/assignments/${attempt.assignment_id}`
    : `/learn/exercises/${attempt.exercise_id}`;
  const isDictation = exercise?.exercise_type === "dictation";
  const retryLabel = completed ? "Practice again" : "Continue practice";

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
            {completed ? "Overall accuracy" : "Attempt in progress"}
          </p>
          <p className="mt-2 text-4xl font-semibold">
            {percentage === null ? "—" : `${percentage}%`}
          </p>
        </div>
        {canPracticeAgain &&
          (isDictation && completed ? (
            <RetryDictationLink className={actionClass} href={retryHref}>
              {retryLabel}
            </RetryDictationLink>
          ) : (
            <Link className={actionClass} href={retryHref}>
              {retryLabel}
            </Link>
          ))}
      </div>

      {!reviewUnlocked && (
        <div role="status" className="mb-6 rounded-xl border bg-muted/40 p-5 text-sm text-muted-foreground">
          Answer review is locked until you complete all required items for this exercise.
        </div>
      )}

      <h2 className="mb-5 text-xl font-semibold">Your answers</h2>
      <div className="space-y-4">
        {answers.length === 0 && <p className="text-sm text-muted-foreground">No saved answers are available.</p>}
        {answers.map(({ answer, context, feedback }, index) => (
          <AnswerReview
            key={answer.id}
            answer={answer}
            context={context}
            feedback={feedback}
            part={context?.partId ? parts.get(context.partId) : undefined}
            media={media}
            index={index}
            reviewUnlocked={reviewUnlocked}
            isDictation={isDictation}
          />
        ))}
      </div>
    </>
  );
}
