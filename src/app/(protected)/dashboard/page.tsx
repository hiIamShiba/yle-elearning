import Link from "next/link";
import { RetryDictationLink } from "@/features/exercises/dictation/RetryDictationLink";
import { studentAssignments } from "@/features/classroom/queries";
import { getProfile } from "@/lib/auth/get-profile";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadLearning } from "@/features/learning/loader";
import { attemptPercentage, summarizeProgress } from "@/features/learning/progress";
import { actionClass, AttemptList, CourseList, PageHeading } from "@/features/learning/components";

export default async function DashboardPage() {
  const user = await requireAuth();
  const [profile, data, assignments] = await Promise.all([getProfile(), loadLearning(), studentAssignments()]);
  const progress = summarizeProgress(data.attempts);
  const next = data.exercises.find(exercise => !progress.byExercise.get(exercise.id)?.completed) ?? data.exercises[0];
  const latestByAssignment = new Map<string, (typeof data.attempts)[number]>();
  for (const attempt of data.attempts) {
    if (!attempt.assignment_id || !attempt.submitted_at) continue;
    const previous = latestByAssignment.get(attempt.assignment_id);
    if (!previous?.submitted_at || attempt.submitted_at > previous.submitted_at) {
      latestByAssignment.set(attempt.assignment_id, attempt);
    }
  }
  return <div>
    <PageHeading eyebrow="Your learning space" title="Dashboard"><p>Welcome back{profile?.display_name ? `, ${profile.display_name}` : ""}. A little practice goes a long way.</p></PageHeading>
    <section className="mb-8 grid gap-4 sm:grid-cols-3" aria-label="Learning progress">
      {[{ label: "Exercises completed", value: progress.completed }, { label: "Average accuracy", value: progress.average === null ? "—" : `${progress.average}%` }, { label: "Submitted attempts", value: progress.submitted }].map(stat => <div key={stat.label} className="rounded-xl border bg-card p-6"><p className="text-sm text-muted-foreground">{stat.label}</p><p className="mt-3 text-3xl font-semibold tabular-nums">{stat.value}</p></div>)}
    </section>
    {!assignments.length && <section className="mb-10 flex flex-col items-start justify-between gap-6 rounded-xl bg-primary p-7 text-primary-foreground sm:flex-row sm:items-center sm:p-8"><div><p className="mb-2 text-xs font-medium uppercase tracking-widest opacity-80">One step at a time</p><h2 className="text-2xl font-semibold">Ready for your next listening session?</h2><p className="mt-2 text-sm opacity-90">Listen closely, type what you hear, and learn from each result.</p></div>{next ? <RetryDictationLink href={`/learn/exercises/${next.id}`} className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-background px-5 py-3 text-sm font-semibold text-foreground hover:opacity-90">Start practicing</RetryDictationLink> : <Link href="/learn" className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-background px-5 py-3 text-sm font-semibold text-foreground hover:opacity-90">Explore courses</Link>}</section>}
    {assignments.length > 0 && <section className="mb-10">
      <h2 className="mb-5 text-xl font-semibold">Class assignments</h2>
      <ul className="divide-y rounded-xl border bg-card">
        {assignments.map(assignment => {
          const latest = latestByAssignment.get(assignment.id);
          return <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <p className="font-medium">{assignment.title ?? "Exercise withdrawn"}</p>
              <p className="text-sm text-muted-foreground">{latest ? `Submitted · ${attemptPercentage(latest)}%` : "Awaiting submission"}</p>
            </div>
            {assignment.title && (latest ? <RetryDictationLink href={`/assignments/${assignment.id}`} className={actionClass}>Retry assignment</RetryDictationLink> : <Link href={`/assignments/${assignment.id}`} className={actionClass}>Start assignment</Link>)}
            {latest && <Link href={`/history/${latest.id}`} className="text-sm text-primary underline">View saved result</Link>}
          </li>;
        })}
      </ul>
    </section>}
    <section className="mb-10"><div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-semibold">Your courses</h2><Link href="/learn" className="text-sm font-medium text-primary underline underline-offset-4">Browse courses</Link></div><CourseList data={data} /></section>
    <section className="mb-10"><div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-semibold">Recent activity</h2><Link href="/history" className="text-sm font-medium text-primary underline underline-offset-4">View all attempts</Link></div><AttemptList attempts={data.attempts.slice(0, 5)} exercises={data.exercises} /></section>
    <aside className="rounded-xl border p-5 text-sm"><p className="text-muted-foreground">Signed in as {user.email}</p><dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3"><div><dt className="text-xs text-muted-foreground">Display name</dt><dd data-testid="display-name">{profile?.display_name ?? "—"}</dd></div><div><dt className="text-xs text-muted-foreground">Role</dt><dd data-testid="role">{profile?.role ?? "—"}</dd></div></dl>{(profile?.role === "teacher" || profile?.role === "admin") && <Link className={actionClass + " mt-4"} href="/teacher">Open teacher workspace</Link>}</aside>
  </div>;
}
