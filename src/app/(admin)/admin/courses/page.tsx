import Link from "next/link";
import { listAdminCourses } from "@/features/admin/queries";
import { CourseForm } from "@/features/content/forms";

export default async function AdminCoursesPage() {
  const { courses, skills, links, teacherCourses, enrollments, exercises } = await listAdminCourses();

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <Link href="/admin" className="text-sm text-primary underline">
        Back to admin workspace
      </Link>
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Courses & rosters</h1>
        <p className="mt-3 text-muted-foreground">
          Create courses, manage skills, assign teachers, and enroll or provision students.
        </p>
      </header>

      <div className="space-y-4">
        {courses.map((course) => {
          const teacherCount = teacherCourses.filter((tc) => tc.course_id === course.id).length;
          const studentCount = enrollments.filter((en) => en.course_id === course.id).length;
          const exerciseCount = exercises.filter((ex) => ex.course_id === course.id).length;
          return (
            <details key={course.id} className="rounded-xl border bg-card p-6">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-4 font-semibold">
                <span>
                  {course.name}{" "}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {course.is_published ? "Published" : "Draft"} · {teacherCount} teacher(s) ·{" "}
                    {studentCount} student(s) · {exerciseCount} exercise(s)
                  </span>
                </span>
                <Link
                  href={`/admin/courses/${course.id}`}
                  className="text-sm font-medium text-primary underline"
                >
                  Open roster
                </Link>
              </summary>
              <div className="mt-6">
                <CourseForm
                  course={course}
                  skills={skills}
                  assigned={links.filter((link) => link.course_id === course.id).map((link) => link.skill_id)}
                />
              </div>
            </details>
          );
        })}
      </div>

      <section className="rounded-xl border bg-card p-6">
        <h2 className="mb-6 text-lg font-semibold">Create a course</h2>
        <CourseForm skills={skills} />
      </section>
    </div>
  );
}
