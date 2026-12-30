import { PendingLink as Link } from "@/components/pending-link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { RetryDictationLink } from "@/features/exercises/dictation/RetryDictationLink";
import { studentAssignments } from "@/features/classroom/queries";
import { getProfile } from "@/lib/auth/get-profile";
import { requireAuth } from "@/lib/auth/require-auth";
import { getRoleHome } from "@/lib/auth/workspace-home";
import { loadLearning } from "@/features/learning/loader";
import { attemptPercentage, isAttemptCompleted, summarizeDictationPracticeProgress, summarizeProgress } from "@/features/learning/progress";
import { actionClass, AttemptList, CourseList, PageHeading } from "@/features/learning/components";

export default async function DashboardPage() {
  const user = await requireAuth();
  const profile = await getProfile();
  if (profile && profile.role !== "student") {
    redirect(getRoleHome(profile.role));
  }
  const [data, assignments] = await Promise.all([loadLearning(), studentAssignments()]);
  const progress = summarizeProgress(data.attempts);
  const completedIds = new Set(data.exercises.filter(exercise => progress.byExercise.get(exercise.id)?.completed).map(exercise => exercise.id));
  const dictationProgress = summarizeDictationPracticeProgress(data.attempts);
  const next = data.exercises.find(exercise => !progress.byExercise.get(exercise.id)?.completed) ?? data.exercises[0];
  type Attempt = (typeof data.attempts)[number];
  const latestByAssignment = new Map<string, Attempt>();
  const latestReviewByAssignment = new Map<string, Attempt>();
  const draftByAssignment = new Map<string, Attempt>();
  const exerciseVersions = new Map(data.exercises.map(exercise => [exercise.id, exercise.content_revision]));
  for (const attempt of data.attempts) {
    const assignmentId = attempt.assignment_id;
    if (!assignmentId) continue;
    const matchesVersion = exerciseVersions.get(attempt.exercise_id) === attempt.exercise_version;
    if (isAttemptCompleted(attempt) && attempt.submitted_at) {
      const previous = latestByAssignment.get(assignmentId);
      if (!previous?.submitted_at || attempt.submitted_at > previous.submitted_at) {
        latestByAssignment.set(assignmentId, attempt);
      }
      const priorReview = latestReviewByAssignment.get(assignmentId);
      if ((matchesVersion || !exerciseVersions.has(attempt.exercise_id)) && attempt.review_unlocked &&
        (!priorReview?.submitted_at || attempt.submitted_at > priorReview.submitted_at)) {
        latestReviewByAssignment.set(assignmentId, attempt);
      }
    } else if (matchesVersion && !attempt.submitted_at && !draftByAssignment.has(assignmentId)) {
      draftByAssignment.set(assignmentId, attempt);
    }
  }
  const studyByExercise = new Set(data.studyCompletions.map(item => item.exercise_id));

  return <div>
    <PageHeading title="Dashboard"><p>Welcome back{profile?.display_name ? `, ${profile.display_name}` : ""}. A little practice goes a long way.</p></PageHeading>
    <div className="learning-workspace">
    <div className="min-w-0 space-y-9">
    {!assignments.length && <section className="next-practice"><div className="flex items-center gap-3 text-sm text-primary-foreground/80"><Icon name={next?.exercise_type === "dictation" || next?.exercise_type === "listening_test" || !next ? "headphones" : "book"} className="size-5" /><span>{next && next.exercise_type !== "dictation" ? "Next practice" : "Listening practice"}</span></div><h2 className="mt-5 max-w-sm text-2xl font-semibold leading-snug tracking-tight">{next && next.exercise_type !== "dictation" ? "Ready for your next practice session?" : "Ready for your next listening session?"}</h2><p className="mt-3 max-w-md text-sm leading-6 text-primary-foreground/80">{next && next.exercise_type !== "dictation" ? "Open your next activity and build momentum one step at a time." : "Listen closely, type what you hear, and learn from each result."}</p><div className="mt-7 flex flex-wrap items-center justify-between gap-5 border-t border-primary-foreground/20 pt-5">{next && <p className="min-w-0 text-sm font-medium">{next.title}</p>}{next ? (next.exercise_type === "dictation" ? <RetryDictationLink href={`/learn/exercises/${next.id}`} className="practice-action">Start practicing<Icon name="arrow" className="size-4" /></RetryDictationLink> : <Link href={`/learn/exercises/${next.id}`} className="practice-action">Start practicing<Icon name="arrow" className="size-4" /></Link>) : <Link href="/learn" className="practice-action">Explore courses<Icon name="arrow" className="size-4" /></Link>}</div></section>}
    {assignments.length > 0 && <section>
      <div className="mb-5 flex items-center gap-3"><Icon name="teaching" className="size-5 text-primary" /><h2 className="text-xl font-semibold">Class assignments</h2><span className="ml-auto text-xs text-muted-foreground">{assignments.length} assigned</span></div>
      <ul className="divide-y rounded-xl border bg-card">
        {assignments.map(assignment => {
          const latest = latestByAssignment.get(assignment.id);
          const review = latestReviewByAssignment.get(assignment.id);
          const draft = draftByAssignment.get(assignment.id);
          const continuing = Boolean(draft && (!latest?.submitted_at || draft.started_at > latest.submitted_at));
          const percentage = latest ? attemptPercentage(latest) : null;
          const studiedOnly = !latest && studyByExercise.has(assignment.exercise_id);
          const statusLabel = latest
            ? percentage === null ? "Submitted" : `Submitted · ${percentage}%`
            : studiedOnly
              ? "Study completed (scored check awaiting)"
              : "Awaiting submission";
          const actionLabel = continuing ? "Continue assignment" : latest ? "Retry assignment" : "Start assignment";
          return <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <p className="font-medium">{assignment.title ?? "Exercise withdrawn"}</p>
              <p className="text-sm text-muted-foreground">{statusLabel}</p>
            </div>
            {assignment.title && (latest && !continuing && assignment.exercise_type === "dictation"
              ? <RetryDictationLink href={`/assignments/${assignment.id}`} className={actionClass}>{actionLabel}</RetryDictationLink>
              : <Link href={`/assignments/${assignment.id}`} className={actionClass}>{actionLabel}</Link>)}
            {review && <Link href={`/history/${review.id}`} className="text-sm text-primary underline">View latest result</Link>}
          </li>;
        })}
      </ul>
    </section>}
    <section><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold tracking-tight">Your courses</h2><Link href="/learn" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">Browse courses<Icon name="arrow" className="size-4" /></Link></div><CourseList data={{ ...data, completedIds }} layout="list" /></section>
    </div>
    <aside className="min-w-0 space-y-8" aria-label="Learning summary">
      <section className="rounded-xl border bg-card p-6" aria-label="Learning progress"><h2 className="mb-5 flex items-center gap-3 text-base font-semibold"><Icon name="overview" className="size-[18px] text-primary" />Your progress</h2><dl className="divide-y">{[{ label: "Exercises completed", value: progress.completed }, { label: "Average accuracy", value: progress.average === null ? "—" : `${progress.average}%` }, { label: "Submitted attempts", value: progress.submitted }].map(stat => <div key={stat.label} className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"><dt className="text-sm text-muted-foreground">{stat.label}</dt><dd className="text-xl font-semibold tabular-nums">{stat.value}</dd></div>)}</dl></section>
      <section className="rounded-xl border bg-card p-6" aria-label="Dictation practice progress">
        <h2 className="mb-5 flex items-center gap-3 text-base font-semibold"><Icon name="headphones" className="size-[18px] text-primary" />Dictation practice</h2>
        <dl className="divide-y">
          {[
            { label: "First-check accuracy", value: dictationProgress.averageFirstCheck === null ? "—" : `${dictationProgress.averageFirstCheck}%` },
            { label: "Completed sessions", value: dictationProgress.completedSessions },
            { label: "Exercises practised", value: dictationProgress.completedExercises },
          ].map((stat) => (
            <div key={stat.label} className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
              <dt className="text-sm text-muted-foreground">{stat.label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{stat.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="activity-rail"><div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Recent activity</h2><Icon name="history" className="size-[18px] text-muted-foreground" /></div><AttemptList attempts={data.attempts.slice(0, 3)} exercises={data.exercises} historicalExerciseMeta={data.historicalExerciseMeta} /><Link href="/history" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">View all attempts<Icon name="arrow" className="size-4" /></Link></section>
    </aside>
    </div>
    <footer className="mt-10 flex flex-wrap items-start justify-between gap-4 border-t pt-5 text-xs text-muted-foreground"><div className="min-w-0"><p className="break-all">Signed in as {user.email}</p><dl className="mt-2 flex flex-wrap gap-x-5 gap-y-2"><div className="flex gap-2"><dt>Display name</dt><dd data-testid="display-name">{profile?.display_name ?? "—"}</dd></div><div className="flex gap-2"><dt>Role</dt><dd data-testid="role">{profile?.role ?? "—"}</dd></div></dl></div>{(profile?.role === "teacher" || profile?.role === "admin") && <Link className="inline-flex min-h-11 items-center gap-2 font-medium text-primary hover:underline" href="/teacher">Open teacher workspace<Icon name="arrow" className="size-4" /></Link>}</footer>
  </div>;
}
