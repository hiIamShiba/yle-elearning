import { DictationExercise } from "@/features/exercises/dictation/DictationExercise";
import { loadDictationExercise } from "@/features/exercises/dictation/loader";
import { requireAuth } from "@/lib/auth/require-auth";

export default async function DictationExercisePage({ params }: PageProps<"/learn/exercises/[exerciseId]">) {
  const user = await requireAuth();
  const { exerciseId } = await params;
  const payload = await loadDictationExercise(exerciseId);
  return <DictationExercise payload={payload} userId={user.id} />;
}
