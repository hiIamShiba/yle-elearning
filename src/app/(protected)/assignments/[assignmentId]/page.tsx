import { DictationExercise } from "@/features/exercises/dictation/DictationExercise";
import { loadDictationExercise } from "@/features/exercises/dictation/loader";
import { requireAuth } from "@/lib/auth/require-auth";
import { studentAssignment } from "@/features/classroom/queries";

export default async function AssignmentPage({ params }: PageProps<"/assignments/[assignmentId]">) {
  const {assignmentId} = await params;
  const [assignment, user] = await Promise.all([studentAssignment(assignmentId), requireAuth()]);
  const payload = await loadDictationExercise(assignment.exercise_id);
  return <DictationExercise payload={payload} assignmentId={assignment.id} userId={user.id} />;
}
