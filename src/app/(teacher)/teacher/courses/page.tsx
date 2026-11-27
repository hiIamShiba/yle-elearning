import Link from "next/link";
import { contentCatalog } from "@/features/content/queries";
import { CourseForm } from "@/features/content/forms";
export default async function TeacherCoursesPage() {
  const {courses, skills, links} = await contentCatalog();
  return <div className="mx-auto max-w-4xl space-y-8"><Link href="/teacher" className="text-sm text-primary underline">Back to teacher area</Link><header><h1 className="text-3xl font-semibold tracking-tight">Courses & skills</h1><p className="mt-3 text-muted-foreground">Organize your learning library. Exercises appear under their assigned skill in each course.</p></header>{courses.map(course => <details key={course.id} className="rounded-xl border bg-card p-6"><summary className="cursor-pointer font-semibold">{course.name} <span className="ml-2 text-xs font-normal text-muted-foreground">{course.is_published ? "Published" : "Draft"}</span></summary><div className="mt-6"><CourseForm course={course} skills={skills} assigned={links.filter(link => link.course_id === course.id).map(link => link.skill_id)}/></div></details>)}<section className="rounded-xl border bg-card p-6"><h2 className="mb-6 text-lg font-semibold">Create a course</h2><CourseForm skills={skills}/></section></div>;
}
