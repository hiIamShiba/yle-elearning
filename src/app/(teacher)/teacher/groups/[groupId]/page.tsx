import Link from "next/link";
import { AssignmentForm, MemberForm } from "@/features/classroom/forms";
import { teacherGroup } from "@/features/classroom/queries";

export default async function GroupPage({ params }: PageProps<"/teacher/groups/[groupId]">) {
  const { groupId } = await params;
  const { group, courseName, roster, assignments, exercises } = await teacherGroup(groupId);
  return (
    <div className="space-y-8">
      <header>
        <Link href="/teacher/groups" className="text-sm text-primary underline">
          Class groups
        </Link>
        <p className="mt-3 text-xs font-medium text-muted-foreground">{courseName}</p>
        <h1 className="mt-1 text-3xl font-semibold">{group.name}</h1>
      </header>
      <section className="rounded-xl border bg-card p-6">
        <h2 className="mb-4 text-xl font-semibold">Students</h2>
        {roster.length ? (
          <ul className="mb-6 space-y-2">
            {roster.map((student) => (
              <li key={student.student_id}>{student.display_name || "Student"}</li>
            ))}
          </ul>
        ) : (
          <p className="mb-6 text-muted-foreground">No students added yet.</p>
        )}
        <MemberForm groupId={group.id} />
      </section>
      <section className="rounded-xl border bg-card p-6">
        <h2 className="mb-4 text-xl font-semibold">Assign an exercise</h2>
        <AssignmentForm groupId={group.id} exercises={exercises} />
      </section>
      <section>
        <h2 className="mb-4 text-xl font-semibold">Assignments</h2>
        {assignments.length ? (
          <ul className="divide-y rounded-xl border bg-card">
            {assignments.map((assignment) => (
              <li key={assignment.id} className="p-5">
                <Link
                  className="font-medium text-primary underline"
                  href={`/teacher/assignments/${assignment.id}`}
                >
                  {exercises.find((exercise) => exercise.id === assignment.exercise_id)?.title ??
                    "View assignment"}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No assignments yet.</p>
        )}
      </section>
    </div>
  );
}
