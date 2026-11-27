import { notFound } from "next/navigation";
import { z } from "zod";
import { DictationExercise } from "@/features/exercises/dictation/DictationExercise";
import { loadDictationExercise } from "@/features/exercises/dictation/loader";
import { StructuredExerciseRunner } from "@/features/exercises/structured/StructuredExerciseRunner";
import { loadStructuredExercise } from "@/features/exercises/structured/loader";
import { VocabDeckWorkspace, type VocabMode } from "@/features/exercises/vocab/VocabDeckWorkspace";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseServerClient } from "@/lib/supabase/server";

function parseVocabMode(raw: string | undefined): VocabMode {
  if (raw === "choose-meaning" || raw === "type-word") return raw;
  return "flashcards";
}

export default async function ExercisePage({
  params,
  searchParams,
}: PageProps<"/learn/exercises/[exerciseId]">) {
  const user = await requireAuth();
  const { exerciseId } = await params;
  const resolvedSearch = await searchParams;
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
  if (exercise.exercise_type === "vocab_deck") {
    const mode = typeof resolvedSearch.mode === "string" ? parseVocabMode(resolvedSearch.mode) : "flashcards";
    return <VocabDeckWorkspace payload={payload} initialMode={mode} />;
  }

  return <StructuredExerciseRunner payload={payload} />;
}
