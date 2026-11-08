import Link from "next/link";
import { notFound } from "next/navigation";
import { ExerciseList, PageHeading } from "@/features/learning/components";
import { loadLearning } from "@/features/learning/loader";

export default async function SkillPage({ params }: PageProps<"/learn/courses/[courseSlug]/[skillCode]">) {
  const { courseSlug, skillCode } = await params;
  const data = await loadLearning();
  const course = data.courses.find(course => course.slug === courseSlug);
  const skill = data.skills.find(skill => skill.code === skillCode);
  if (!course || !skill || !data.courseSkills.some(link => link.course_id === course.id && link.skill_id === skill.id)) notFound();
  return <><Link href={`/learn/courses/${course.slug}`} className="mb-6 inline-block text-sm text-primary hover:underline">← {course.name}</Link><PageHeading eyebrow={course.name} title={skill.name}><p>Listen, write, and review. Each attempt helps you hear more clearly.</p></PageHeading><ExerciseList exercises={data.exercises.filter(exercise => exercise.skill_id === skill.id)} attempts={data.attempts} /></>;
}
