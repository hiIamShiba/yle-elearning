import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState, PageHeading } from "@/features/learning/components";
import { loadLearning } from "@/features/learning/loader";
import { summarizeProgress } from "@/features/learning/progress";

export default async function CoursePage({ params }: PageProps<"/learn/courses/[courseSlug]">) {
  const { courseSlug } = await params;
  const data = await loadLearning();
  const course = data.courses.find(course => course.slug === courseSlug);
  if (!course) notFound();
  const skillIds = new Set(data.courseSkills.filter(link => link.course_id === course.id).map(link => link.skill_id));
  const skills = data.skills.filter(skill => skillIds.has(skill.id));
  const progress = summarizeProgress(data.attempts);
  return <><Link href="/learn" className="mb-6 inline-block text-sm text-primary hover:underline">← All courses</Link><PageHeading eyebrow={course.level ?? "English course"} title={course.name}><p>{course.description ?? "Pick a skill to begin practicing."}</p></PageHeading><h2 className="mb-5 text-xl font-semibold">Explore your skills</h2>{skills.length ? <div className="grid gap-4 sm:grid-cols-2">{skills.map(skill => {
    const exercises = data.exercises.filter(exercise => exercise.skill_id === skill.id);
    const completed = exercises.filter(exercise => progress.byExercise.get(exercise.id)?.completed).length;
    return <Link key={skill.id} href={`/learn/courses/${course.slug}/${skill.code}`} className="group rounded-xl border bg-card p-7 transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"><p className="mb-4 text-xs font-medium uppercase tracking-widest text-primary">{exercises.length ? "Practice available" : "Coming soon"}</p><h3 className="text-xl font-semibold">{skill.name} <span aria-hidden="true" className="float-right text-primary">→</span></h3><p className="mt-3 text-sm text-muted-foreground">{exercises.length} dictation exercises · {completed} completed</p></Link>;
  })}</div> : <EmptyState title="Skills are being prepared">Your teacher will add skills to this course soon.</EmptyState>}</>;
}
