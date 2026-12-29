import { PendingLink as Link } from "@/components/pending-link";
import { notFound } from "next/navigation";
import { ExerciseList, PageHeading } from "@/features/learning/components";
import { loadLearning } from "@/features/learning/loader";
import { Icon } from "@/components/ui/icon";
import { summarizeProgress } from "@/features/learning/progress";
import { getPracticeAvailability, getUnfinishedPractice } from "@/features/exercises/dictation/practice/loader";

export default async function SkillPage({ params }: PageProps<"/learn/courses/[courseSlug]/[skillCode]">) {
  const { courseSlug, skillCode } = await params;
  const data = await loadLearning();
  const course = data.courses.find(course => course.slug === courseSlug);
  const skill = data.skills.find(skill => skill.code === skillCode);
  if (!course || !skill || !data.courseSkills.some(link => link.course_id === course.id && link.skill_id === skill.id)) notFound();
  const exercises = data.exercises.filter(exercise => exercise.course_id === course.id && exercise.skill_id === skill.id);
  const dictations = exercises.filter(exercise => exercise.exercise_type === "dictation");
  const [studyDictations, unfinishedDictations] = await Promise.all([
    getPracticeAvailability(dictations.map(exercise => exercise.id)),
    getUnfinishedPractice(dictations),
  ]);
  const progress = summarizeProgress(data.attempts);
  const completed = exercises.filter(exercise => progress.byExercise.get(exercise.id)?.completed).length;
  return <><Link href={`/learn/courses/${course.slug}`} className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm text-primary hover:underline"><Icon name="arrow" className="size-4 rotate-180" />{course.name}</Link><PageHeading title={skill.name}><p>Study, practice, and review your progress step by step.</p></PageHeading><div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-y py-4"><h2 className="flex items-center gap-3 text-sm font-semibold"><Icon name={skill.code === "LISTENING" ? "headphones" : "book"} className="size-5 text-primary" />Available exercises</h2><p className="text-xs text-muted-foreground">{completed} of {exercises.length} completed</p></div><ExerciseList unfinishedDictations={unfinishedDictations} studyDictations={studyDictations} exercises={exercises} attempts={data.attempts} studyCompletions={data.studyCompletions} exerciseCompletions={data.exerciseCompletions} /></>;
}
