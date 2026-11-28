import { studentAssignment } from "@/features/classroom/queries";
import { renderExerciseRunner } from "@/features/exercises/dispatch-runner";
import { requireAuth } from "@/lib/auth/require-auth";

export default async function AssignmentPage({
  params,
  searchParams,
}: PageProps<"/assignments/[assignmentId]">) {
  const { assignmentId } = await params;
  const resolvedSearch = await searchParams;
  const [assignment, user] = await Promise.all([studentAssignment(assignmentId), requireAuth()]);
  const modeParam = typeof resolvedSearch.mode === "string" ? resolvedSearch.mode : undefined;

  return renderExerciseRunner({
    userId: user.id,
    exerciseId: assignment.exercise_id,
    assignmentId: assignment.id,
    modeParam,
  });
}
