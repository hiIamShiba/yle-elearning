import { renderExerciseRunner } from "@/features/exercises/dispatch-runner";
import { requireAuth } from "@/lib/auth/require-auth";

export default async function ExercisePage({
  params,
  searchParams,
}: PageProps<"/learn/exercises/[exerciseId]">) {
  const user = await requireAuth();
  const { exerciseId } = await params;
  const resolvedSearch = await searchParams;
  const modeParam = typeof resolvedSearch.mode === "string" ? resolvedSearch.mode : undefined;

  const reviewAttemptId = typeof resolvedSearch.review === "string" ? resolvedSearch.review : undefined;
  return renderExerciseRunner({ userId: user.id, exerciseId, modeParam, reviewAttemptId });
}
