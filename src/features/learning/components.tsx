import { PendingLink as Link } from "@/components/pending-link";
import { Icon } from "@/components/ui/icon";
import { RetryDictationLink } from "@/features/exercises/dictation/RetryDictationLink";
import { exerciseTypeLabel } from "@/features/exercises/registry";
import {
  attemptPercentage,
  isAttemptCompleted,
  isDictationPracticeAttempt,
  progressLabel,
  summarizeExerciseScores,
  summarizeProgress,
  summarizeStudyProgress,
  summarizeExercisePractice,
  type LearningAttempt,
  type LearningExerciseCompletion,
  type LearningStudyCompletion,
} from "@/features/learning/progress";
import type { LearningData } from "@/features/learning/loader";

export const actionClass =
  "inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary";

export function PageHeading({
  title,
  children,
}: {
  eyebrow?: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-8 space-y-3">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
      {children && <div className="max-w-2xl text-sm leading-6 text-muted-foreground">{children}</div>}
    </header>
  );
}

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="empty-state">
      <Icon name="book" className="mb-5 size-7 text-primary" />
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      <div className="max-w-lg text-sm leading-6 text-muted-foreground">{children}</div>
    </div>
  );
}

export function CourseList({
  data,
  layout = "grid",
}: {
  data: LearningData;
  layout?: "grid" | "list";
}) {
  if (!data.courses.length) {
    return (
      <EmptyState title="No enrolled courses yet">
        Ask your administrator to enroll you in a course to start practicing.
      </EmptyState>
    );
  }
  const progress = summarizeProgress(data.attempts);
  return (
    <div className={`grid gap-5 ${layout === "grid" ? "xl:grid-cols-2" : ""}`}>
      {data.courses.map((course) => {
        const skillIds = new Set(
          data.courseSkills.filter((link) => link.course_id === course.id).map((link) => link.skill_id),
        );
        const exercises = data.exercises.filter(
          (exercise) => exercise.course_id === course.id && skillIds.has(exercise.skill_id),
        );
        const completed = exercises.filter(
          (exercise) => progress.byExercise.get(exercise.id)?.completed,
        ).length;
        const skills = data.skills.filter((skill) => skillIds.has(skill.id));
        return (
          <article key={course.id} className="academy-course">
            <div className="flex items-start gap-5">
              <div className="course-cover">
                <Icon name="book" className="size-7" />
                {course.level && <span className="mt-4 break-words text-sm font-semibold">{course.level}</span>}
              </div>
              <div className="min-w-0 flex-1">
                <p className="mb-2 text-xs text-muted-foreground">
                  {skills.map((skill) => skill.name).join(" · ") || "English practice"}
                </p>
                <h2 className="text-xl font-semibold tracking-tight">{course.name}</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {course.description ?? "Build confidence with focused English practice."}
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap items-end justify-between gap-5 border-t pt-5">
              <div className="min-w-40 flex-1">
                <div className="mb-2 flex justify-between gap-4 text-xs text-muted-foreground">
                  <span>
                    {completed} of {exercises.length} completed
                  </span>
                  <span className="tabular-nums">
                    {exercises.length ? Math.round((completed / exercises.length) * 100) : 0}%
                  </span>
                </div>
                <progress
                  className="block h-1.5 w-full"
                  max={Math.max(exercises.length, 1)}
                  value={completed}
                  aria-label={`${course.name} completion`}
                />
              </div>
              <Link
                className="inline-flex min-h-11 items-center gap-3 text-sm font-semibold text-primary hover:underline"
                href={`/learn/courses/${course.slug}`}
              >
                Open course
                <Icon name="arrow" className="size-4" />
              </Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function ExerciseList({
  exercises,
  attempts,
  studyCompletions = [],
  exerciseCompletions = [],
  studyDictations,
  unfinishedDictations,
}: {
  exercises: LearningData["exercises"];
  attempts: LearningAttempt[];
  studyCompletions?: LearningStudyCompletion[];
  exerciseCompletions?: LearningExerciseCompletion[];
  studyDictations?: ReadonlySet<string>;
  unfinishedDictations?: ReadonlySet<string>;
}) {
  const progress = summarizeProgress(attempts);
  const scores = summarizeExerciseScores(attempts);
  const studied = summarizeStudyProgress(studyCompletions);
  const practice = summarizeExercisePractice(
    attempts,
    exerciseCompletions,
    new Map(exercises.map((exercise) => [exercise.id, exercise.content_revision])),
  );
  if (!exercises.length) {
    return (
      <EmptyState title="No exercises yet">
        Your teacher will add practice here when it is ready.
      </EmptyState>
    );
  }
  return (
    <div className="divide-y rounded-xl border bg-card">
      {exercises.map((exercise, index) => {
        const saved = progress.byExercise.get(exercise.id);
        const exerciseScores = scores.get(exercise.id);
        const isStudied = studied.has(exercise.id);
        const done = Boolean(saved?.completed || isStudied);
        const isDictation = exercise.exercise_type === "dictation";
        const isVocab = exercise.exercise_type === "vocab_deck";
        const { latestResult, latestDraft } = practice.get(exercise.id) ?? {};
        const continuePractice = Boolean(
          latestDraft && (!latestResult?.submitted_at || latestDraft.started_at > latestResult.submitted_at),
        );
        const actionLabel = continuePractice
          ? "Continue practice"
          : latestResult || saved?.completed
            ? "Practice again"
            : isStudied
              ? "Review or practice"
              : "Start practice";
        return (
          <article key={exercise.id} id={`exercise-${exercise.id}`} className="exercise-row scroll-mt-24">
            <span
              className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-medium ${
                done ? "bg-accent text-primary" : "border text-muted-foreground"
              }`}
              aria-label={done ? "Completed" : undefined}
            >
              {done ? <Icon name="check" className="size-5" /> : index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold">{exercise.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {exerciseTypeLabel(exercise.exercise_type)}
                {exercise.difficulty ? ` · ${exercise.difficulty}` : ""}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {progressLabel(saved, isStudied)}
                {exerciseScores?.standardBest !== null && exerciseScores?.standardBest !== undefined
                  ? ` · Best ${exerciseScores.standardBest}%`
                  : null}
                {exerciseScores?.firstCheckBest !== null && exerciseScores?.firstCheckBest !== undefined
                  ? ` · Best first-check ${exerciseScores.firstCheckBest}%`
                  : null}
              </p>
            </div>
            <div className="ml-14 flex min-w-0 flex-wrap items-center gap-3 sm:ml-0 sm:justify-end">
              {isVocab ? (
                <>
                  <Link className={actionClass} href={`/learn/exercises/${exercise.id}?mode=flashcards`}>
                    Flashcards
                  </Link>
                  <Link
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border bg-background px-4 py-2 text-sm font-medium hover:bg-muted/60"
                    href={`/learn/exercises/${exercise.id}?mode=choose-meaning`}
                  >
                    Choose the meaning
                  </Link>
                  <Link
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border bg-background px-4 py-2 text-sm font-medium hover:bg-muted/60"
                    href={`/learn/exercises/${exercise.id}?mode=type-word`}
                  >
                    Type the word
                  </Link>
                </>
              ) : studyDictations?.has(exercise.id) ? (
                <>
                  <Link className={actionClass} href={`/learn/exercises/${exercise.id}`}>
                    {unfinishedDictations?.has(exercise.id) ? "Resume dictation" : actionLabel}
                  </Link>
                  <Link className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
                    href={`/learn/exercises/${exercise.id}?mode=dictation`}>
                    Start without preview
                  </Link>
                </>
              ) : isDictation && saved?.completed && !continuePractice ? (
                <RetryDictationLink className={actionClass} href={`/learn/exercises/${exercise.id}`}>
                  {actionLabel}
                </RetryDictationLink>
              ) : (
                <Link className={actionClass} href={`/learn/exercises/${exercise.id}`}>
                  {actionLabel}
                </Link>
              )}
              {latestResult && (
                <Link
                  className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
                  href={`/history/${latestResult.id}`}
                >
                  View latest result
                </Link>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function AttemptList({
  attempts,
  exercises,
  historicalExerciseMeta = [],
}: {
  attempts: LearningAttempt[];
  exercises: { id: string; title: string }[];
  historicalExerciseMeta?: LearningData["historicalExerciseMeta"];
}) {
  const names = new Map<string, string>();
  for (const exercise of historicalExerciseMeta) {
    names.set(exercise.id, exercise.title);
  }
  for (const exercise of exercises) {
    names.set(exercise.id, exercise.title);
  }
  if (!attempts.length) {
    return (
      <EmptyState title="Make your first attempt">
        <p>Choose an exercise and submit your answers. Your results will appear here.</p>
        <Link href="/learn" className="mt-4 inline-block font-medium text-primary underline underline-offset-4">
          Browse courses
        </Link>
      </EmptyState>
    );
  }
  return (
    <div className="divide-y rounded-xl border bg-card">
      {attempts.map((attempt) => {
        const percentage = attemptPercentage(attempt);
        const completed = isAttemptCompleted(attempt);
        const isPractice = isDictationPracticeAttempt(attempt);
        return (
          <article key={attempt.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <Link href={`/history/${attempt.id}`} className="font-medium hover:underline">
                {names.get(attempt.exercise_id) ?? "Past exercise"}
              </Link>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatAttemptDate(attempt.submitted_at ?? attempt.started_at)} ·{" "}
                {completed ? (isPractice ? "Completed · First-check sentences" : "Completed") : "In progress"}
              </p>
            </div>
            <div className="flex items-center gap-5">
              <span className="rounded-xl bg-primary/10 px-3 py-2 font-semibold text-primary tabular-nums">
                {percentage === null ? "—" : `${percentage}%`}
                {percentage !== null && isPractice ? <span className="sr-only"> first-check sentence accuracy</span> : null}
              </span>
              <Link href={`/history/${attempt.id}`} className="text-sm font-medium text-primary underline underline-offset-4">
                View result
              </Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function formatAttemptDate(date: string) {
  return (
    new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(
      new Date(date),
    ) + " UTC"
  );
}
