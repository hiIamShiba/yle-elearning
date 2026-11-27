import { attemptPercentage } from "@/features/learning/progress";
import Link from "next/link";
import { teacherAssignment } from "@/features/classroom/queries";

export default async function AssignmentResultsPage({ params }: PageProps<"/teacher/assignments/[assignmentId]">) {
  const {assignmentId} = await params;
  const {group, title, roster} = await teacherAssignment(assignmentId);
  return <div className="space-y-8"><header><Link href={`/teacher/groups/${group.id}`} className="text-sm text-primary underline">{group.name}</Link><h1 className="mt-3 text-3xl font-semibold">{title}</h1><p className="mt-2 text-muted-foreground">Latest submitted result for each student.</p></header><div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="p-4">Student</th><th className="p-4">Status</th><th className="p-4">Score</th><th className="p-4">Submitted</th></tr></thead><tbody>{roster.map(student => <tr key={student.student_id} className="border-b last:border-0"><td className="p-4">{student.display_name || "Student"}</td><td className="p-4">{student.submitted_at ? "Submitted" : "Awaiting submission"}</td><td className="p-4">{student.submitted_at ? `${attemptPercentage(student)}%` : "—"}</td><td className="p-4">{student.submitted_at ? new Date(student.submitted_at).toLocaleString("en-GB", {timeZone: "UTC"}) + " UTC" : "—"}</td></tr>)}</tbody></table>{!roster.length && <p className="p-5 text-muted-foreground">No students in this group yet.</p>}</div></div>;
}
