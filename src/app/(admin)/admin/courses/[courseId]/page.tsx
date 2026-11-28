import Link from "next/link";
import {
  AssignTeacherForm,
  EnrollStudentForm,
  ProvisionStudentForm,
  RemoveStudentButton,
  RemoveTeacherButton,
} from "@/features/admin/forms";
import { loadCourseRoster } from "@/features/admin/queries";

export default async function AdminCourseRosterPage({
  params,
}: PageProps<"/admin/courses/[courseId]">) {
  const { courseId } = await params;
  const {
    course,
    allCourses,
    assignedTeachers,
    availableTeachers,
    enrolledStudents,
    availableStudents,
  } = await loadCourseRoster(courseId);

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <Link href="/admin/courses" className="text-sm text-primary underline">
        ← All courses
      </Link>
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          {course.is_published ? "Published course" : "Draft course"}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{course.name} — Roster</h1>
        <p className="text-sm text-muted-foreground">
          Assign teachers to manage exercises and groups, or enroll existing and newly provisioned students.
        </p>
      </header>

      <section className="rounded-xl border bg-card p-6 space-y-5">
        <h2 className="text-xl font-semibold">Assigned teachers ({assignedTeachers.length})</h2>
        {assignedTeachers.length ? (
          <ul className="divide-y rounded-lg border">
            {assignedTeachers.map((teacher) => (
              <li key={teacher.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="font-medium">{teacher.displayName}</p>
                  {teacher.email && <p className="text-xs text-muted-foreground">{teacher.email}</p>}
                </div>
                <RemoveTeacherButton courseId={course.id} teacherId={teacher.id} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No teachers assigned to this course yet.</p>
        )}
        <AssignTeacherForm courseId={course.id} teachers={availableTeachers} />
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-5">
        <h2 className="text-xl font-semibold">Enrolled students ({enrolledStudents.length})</h2>
        {enrolledStudents.length ? (
          <ul className="divide-y rounded-lg border">
            {enrolledStudents.map((student) => (
              <li key={student.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="font-medium">{student.displayName}</p>
                  {student.email && <p className="text-xs text-muted-foreground">{student.email}</p>}
                </div>
                <RemoveStudentButton courseId={course.id} studentId={student.id} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No students enrolled in this course yet.</p>
        )}
        <EnrollStudentForm courseId={course.id} students={availableStudents} />
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-4">
        <h2 className="text-xl font-semibold">Provision & enroll a new student</h2>
        <p className="text-sm text-muted-foreground">
          Create a student account and enroll them in one or more courses in one step. Public signup stays closed.
        </p>
        <ProvisionStudentForm currentCourseId={course.id} allCourses={allCourses} />
      </section>
    </div>
  );
}
