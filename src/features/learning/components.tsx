import Link from "next/link";
import { RetryDictationLink } from "@/features/exercises/dictation/RetryDictationLink";
import { attemptPercentage, progressLabel, summarizeProgress, type LearningAttempt } from "@/features/learning/progress";
import type { LearningData } from "@/features/learning/loader";

export const actionClass = "inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary";

export function PageHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return <header className="mb-8 space-y-3"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{eyebrow}</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>{children && <div className="max-w-2xl text-muted-foreground">{children}</div>}</header>;
}

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed bg-card p-8"><h2 className="mb-2 text-lg font-semibold">{title}</h2><div className="text-sm leading-6 text-muted-foreground">{children}</div></div>;
}

export function CourseList({ data }: { data: LearningData }) {
  if (!data.courses.length) return <EmptyState title="Your next course is on its way">Your teacher has not published a course yet. Check back soon.</EmptyState>;
  const progress = summarizeProgress(data.attempts);
  return <div className="grid gap-5 lg:grid-cols-2">{data.courses.map(course => {
    const skillIds = new Set(data.courseSkills.filter(link => link.course_id === course.id).map(link => link.skill_id));
    const exercises = data.exercises.filter(exercise => skillIds.has(exercise.skill_id));
    const completed = exercises.filter(exercise => progress.byExercise.get(exercise.id)?.completed).length;
    return <article key={course.id} className="flex flex-col rounded-xl border bg-card p-6 sm:p-8"><div className="mb-6 flex items-center justify-between gap-4"><span className="rounded-md bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{course.level ?? "English practice"}</span><span className="text-xs text-muted-foreground">{exercises.length} exercises</span></div><h2 className="text-xl font-semibold">{course.name}</h2><p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{course.description ?? "Build confidence with focused English practice."}</p><div className="my-6"><div className="mb-2 flex justify-between text-xs text-muted-foreground"><span>{completed} of {exercises.length} completed</span><span>{exercises.length ? Math.round(completed / exercises.length * 100) : 0}%</span></div><progress className="h-2 w-full accent-primary" max={Math.max(exercises.length, 1)} value={completed} aria-label={`${course.name} completion`} /></div><Link className={actionClass + " self-start"} href={`/learn/courses/${course.slug}`}>Open course</Link></article>;
  })}</div>;
}

export function ExerciseList({ exercises, attempts }: { exercises: LearningData["exercises"]; attempts: LearningAttempt[] }) {
  const progress = summarizeProgress(attempts);
  if (!exercises.length) return <EmptyState title="No exercises yet">Your teacher will add practice here when it is ready.</EmptyState>;
  return <div className="divide-y overflow-hidden rounded-xl border bg-card">{exercises.map((exercise, index) => {
    const saved = progress.byExercise.get(exercise.id);
    return <article key={exercise.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6"><span className="hidden size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-medium text-muted-foreground sm:flex">{String(index + 1).padStart(2, "0")}</span><div className="flex-1"><p className="mb-1 text-xs text-muted-foreground">Dictation{exercise.difficulty ? ` · ${exercise.difficulty}` : ""}</p><h3 className="font-semibold">{exercise.title}</h3><p className="mt-2 text-xs text-muted-foreground">{progressLabel(saved)}{saved?.best !== null && saved?.best !== undefined ? ` · Best ${saved.best}%` : ""}</p></div>{saved?.completed ? <RetryDictationLink className={actionClass} href={`/learn/exercises/${exercise.id}`}>Practice again</RetryDictationLink> : <Link className={actionClass} href={`/learn/exercises/${exercise.id}`}>{saved?.attempts ? "Continue practice" : "Start practice"}</Link>}</article>;
  })}</div>;
}

export function AttemptList({ attempts, exercises }: { attempts: LearningAttempt[]; exercises: LearningData["exercises"] }) {
  const names = new Map(exercises.map(exercise => [exercise.id, exercise.title]));
  if (!attempts.length) return <EmptyState title="Make your first attempt"><p>Choose an exercise and submit your answers. Your results will appear here.</p><Link href="/learn" className="mt-4 inline-block font-medium text-primary underline underline-offset-4">Browse courses</Link></EmptyState>;
  return <div className="divide-y rounded-xl border bg-card">{attempts.map(attempt => {
    const percentage = attemptPercentage(attempt);
    return <article key={attempt.id} className="flex flex-wrap items-center justify-between gap-4 p-5"><div><Link href={`/history/${attempt.id}`} className="font-medium hover:underline">{names.get(attempt.exercise_id) ?? "Exercise no longer available"}</Link><p className="mt-1 text-xs text-muted-foreground">{formatAttemptDate(attempt.submitted_at ?? attempt.started_at)} · {attempt.submitted_at ? "Submitted" : "In progress"}</p></div><div className="flex items-center gap-5"><span className="font-semibold tabular-nums">{percentage === null ? "—" : `${percentage}%`}</span><Link href={`/history/${attempt.id}`} className="text-sm font-medium text-primary underline underline-offset-4">View result</Link></div></article>;
  })}</div>;
}

export function formatAttemptDate(date: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(date)) + " UTC";
}
