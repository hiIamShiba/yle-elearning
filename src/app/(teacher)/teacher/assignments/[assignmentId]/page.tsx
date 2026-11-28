import Link from "next/link";
import { teacherAssignment } from "@/features/classroom/queries";
import { exerciseTypeLabel } from "@/features/exercises/registry";
import { attemptPercentage } from "@/features/learning/progress";

export default async function AssignmentResultsPage({
  params,
}: PageProps<"/teacher/assignments/[assignmentId]">) {
  const { assignmentId } = await params;
  const { group, title, exerciseType, roster } = await teacherAssignment(assignmentId);

  return (
    <div className="space-y-8">
      <header>
        <Link href={`/teacher/groups/${group.id}`} className="text-sm text-primary underline">
          {group.name}
        </Link>
        <p className="mt-3 text-xs font-medium text-primary">{exerciseTypeLabel(exerciseType)}</p>
        <h1 className="mt-1 text-3xl font-semibold">{title}</h1>
        <p className="mt-2 text-muted-foreground">
          Latest scored submission and study completion for each student in this group.
        </p>
      </header>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="p-4">Student</th>
              <th className="p-4">Scored status</th>
              <th className="p-4">Score</th>
              <th className="p-4">Study progress</th>
              <th className="p-4">Submitted</th>
              <th className="p-4">Details</th>
            </tr>
          </thead>
          <tbody>
            {roster.map((student) => {
              const pct = student.submitted_at
                ? attemptPercentage({
                    score: student.score,
                    max_score: student.max_score,
                    submitted_at: student.submitted_at,
                    is_completed: student.is_completed,
                  })
                : null;
              return (
                <tr key={student.student_id} className="border-b last:border-0">
                  <td className="p-4">{student.display_name || "Student"}</td>
                  <td className="p-4">
                    {student.submitted_at
                      ? student.is_completed
                        ? "Completed"
                        : "Submitted"
                      : "Awaiting submission"}
                  </td>
                  <td className="p-4 tabular-nums">{pct === null ? "—" : `${pct}%`}</td>
                  <td className="p-4">
                    {student.study_completed_at ? "Studied" : "—"}
                  </td>
                  <td className="p-4 text-xs text-muted-foreground">
                    {student.submitted_at
                      ? new Date(student.submitted_at).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC"
                      : "—"}
                  </td>
                  <td className="p-4">
                    {student.latest_attempt_id ? (
                      <Link
                        href={`/teacher/results/${student.latest_attempt_id}`}
                        className="text-primary underline underline-offset-4"
                      >
                        View answers
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!roster.length && (
          <p className="p-5 text-muted-foreground">No students in this group yet.</p>
        )}
      </div>
    </div>
  );
}
