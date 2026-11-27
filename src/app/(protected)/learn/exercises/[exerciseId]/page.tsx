import { notFound } from "next/navigation";
import { z } from "zod";
import { DictationExercise } from "@/features/exercises/dictation/DictationExercise";
import { loadDictationExercise } from "@/features/exercises/dictation/loader";
import { StructuredExerciseRunner } from "@/features/exercises/structured/StructuredExerciseRunner";
import { loadStructuredExercise } from "@/features/exercises/structured/loader";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export default async function ExercisePage({ params }: PageProps<"/learn/exercises/[exerciseId]">) {
  const user = await requireAuth();
  const { exerciseId } = await params;
  if (!z.uuid().safeParse(exerciseId).success) notFound();

  const supabase = await getSupabaseServerClient();
  const { data: exercise, error } = await supabase
    .from("exercises")
    .select("id, exercise_type, is_published")
    .eq("id", exerciseId)
    .maybeSingle();

  if (error || !exercise || !exercise.is_published) notFound();

  if (exercise.exercise_type === "dictation") {
    const payload = await loadDictationExercise(exerciseId);
    return <DictationExercise payload={payload} userId={user.id} />;
  }

  const payload = await loadStructuredExercise(exerciseId);
  return <StructuredExerciseRunner payload={payload} />;
}
