import Link from "next/link";
import { getProfile } from "@/lib/auth/get-profile";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadLearning } from "@/features/learning/loader";
import { summarizeProgress } from "@/features/learning/progress";
import { actionClass, AttemptList, CourseList, PageHeading } from "@/features/learning/components";

export default async function DashboardPage() {
  const user = await requireAuth();
  const [profile, data] = await Promise.all([getProfile(), loadLearning()]);
  const progress = summarizeProgress(data.attempts);
  const next = data.exercises.find(exercise => !progress.byExercise.get(exercise.id)?.completed) ?? data.exercises[0];
  return <div>
    <PageHeading eyebrow="Your learning space" title="Dashboard"><p>Welcome back{profile?.display_name ? `, ${profile.display_name}` : ""}. A little practice goes a long way.</p></PageHeading>
    <section className="mb-8 grid gap-4 sm:grid-cols-3" aria-label="Learning progress">
      {[{ label: "Exercises completed", value: progress.completed }, { label: "Average accuracy", value: progress.average === null ? "—" : `${progress.average}%` }, { label: "Submitted attempts", value: progress.submitted }].map(stat => <div key={stat.label} className="rounded-xl border bg-card p-6"><p className="text-sm text-muted-foreground">{stat.label}</p><p className="mt-3 text-3xl font-semibold tabular-nums">{stat.value}</p></div>)}
    </section>
    <section className="mb-10 flex flex-col items-start justify-between gap-6 rounded-xl bg-primary p-7 text-primary-foreground sm:flex-row sm:items-center sm:p-8"><div><p className="mb-2 text-xs font-medium uppercase tracking-widest opacity-80">One step at a time</p><h2 className="text-2xl font-semibold">Ready for your next listening session?</h2><p className="mt-2 text-sm opacity-90">Listen closely, type what you hear, and learn from each result.</p></div><Link href={next ? `/learn/exercises/${next.id}` : "/learn"} className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-background px-5 py-3 text-sm font-semibold text-foreground hover:opacity-90">{next ? "Start practicing" : "Explore courses"}</Link></section>
    <section className="mb-10"><div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-semibold">Your courses</h2><Link href="/learn" className="text-sm font-medium text-primary underline underline-offset-4">Browse courses</Link></div><CourseList data={data} /></section>
    <section className="mb-10"><div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-semibold">Recent activity</h2><Link href="/history" className="text-sm font-medium text-primary underline underline-offset-4">View all attempts</Link></div><AttemptList attempts={data.attempts.slice(0, 5)} exercises={data.exercises} /></section>
    <aside className="rounded-xl border p-5 text-sm"><p className="text-muted-foreground">Signed in as {user.email}</p><dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3"><div><dt className="text-xs text-muted-foreground">Display name</dt><dd data-testid="display-name">{profile?.display_name ?? "—"}</dd></div><div><dt className="text-xs text-muted-foreground">Role</dt><dd data-testid="role">{profile?.role ?? "—"}</dd></div></dl>{(profile?.role === "teacher" || profile?.role === "admin") && <Link className={actionClass + " mt-4"} href="/teacher">Open teacher workspace</Link>}</aside>
  </div>;
}
