import { PendingLink as Link } from "@/components/pending-link";
import { notFound } from "next/navigation";
import { EmptyState, PageHeading } from "@/features/learning/components";
import { loadLearning } from "@/features/learning/loader";
import { summarizeProgress } from "@/features/learning/progress";
import { Icon } from "@/components/ui/icon";

export default async function CoursePage({ params }: PageProps<"/learn/courses/[courseSlug]">) {
  const { courseSlug } = await params;
  const data = await loadLearning();
  const course = data.courses.find((course) => course.slug === courseSlug);
  if (!course) notFound();
  const skillIds = new Set(
    data.courseSkills.filter((link) => link.course_id === course.id).map((link) => link.skill_id),
  );
  const skills = data.skills.filter((skill) => skillIds.has(skill.id));
  const progress = summarizeProgress(data.attempts);
  const courseExercises = data.exercises.filter((exercise) => exercise.course_id === course.id);
  const exerciseCount = courseExercises.filter((exercise) => skillIds.has(exercise.skill_id)).length;

  return (
    <>
      <Link
        href="/learn"
        className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm text-primary hover:underline"
      >
        <Icon name="arrow" className="size-4 rotate-180" />
        All courses
      </Link>
      <div className="course-intro">
        <div>
          <PageHeading title={course.name}>
            <p>{course.description ?? "Pick a skill to begin practicing."}</p>
          </PageHeading>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="rounded-md bg-accent px-3 py-1.5 font-semibold text-primary">
              {course.level ?? "English course"}
            </span>
            <span>
              {skills.length} {skills.length === 1 ? "skill" : "skills"}
            </span>
            <span>
              {exerciseCount} {exerciseCount === 1 ? "exercise" : "exercises"}
            </span>
          </div>
        </div>
        <Icon name="book" className="hidden size-20 text-primary/50 sm:block" />
      </div>
      <div className="learning-workspace">
        <section>
          <h2 className="mb-5 text-xl font-semibold">Explore your skills</h2>
          {skills.length ? (
            <div className="divide-y rounded-xl border bg-card">
              {skills.map((skill) => {
                const exercises = courseExercises.filter((exercise) => exercise.skill_id === skill.id);
                const completed = exercises.filter(
                  (exercise) => progress.byExercise.get(exercise.id)?.completed,
                ).length;
                return (
                  <Link
                    key={skill.id}
                    href={`/learn/courses/${course.slug}/${skill.code}`}
                    className="skill-row"
                  >
                    <span
                      className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${
                        exercises.length ? "bg-accent text-primary" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      <Icon name={skill.code === "LISTENING" ? "headphones" : "book"} className="size-6" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-semibold">{skill.name}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {exercises.length} {exercises.length === 1 ? "exercise" : "exercises"} · {completed}{" "}
                        completed
                      </p>
                    </div>
                    <span className="hidden text-xs text-muted-foreground sm:block">
                      {exercises.length ? "Practice available" : "Coming soon"}
                    </span>
                    <Icon name="chevron" className="size-4 text-primary" />
                  </Link>
                );
              })}
            </div>
          ) : (
            <EmptyState title="Skills are being prepared">
              Your teacher will add skills to this course soon.
            </EmptyState>
          )}
        </section>
        <aside className="study-guide">
          <h2 className="text-base font-semibold">Make each attempt count</h2>
          <ol className="mt-5 space-y-6">
            {[
              { icon: "headphones" as const, title: "Listen", text: "Play each recording. Replay as often as you need." },
              { icon: "pen" as const, title: "Write", text: "Type what you hear, then submit your answers." },
              { icon: "history" as const, title: "Review", text: "Use your word-by-word feedback to guide your next attempt." },
            ].map((step) => (
              <li key={step.title} className="flex gap-3">
                <Icon name={step.icon} className="mt-0.5 size-[18px] text-primary" />
                <div>
                  <h3 className="text-sm font-medium">{step.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </>
  );
}
