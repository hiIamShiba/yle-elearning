import { notFound } from "next/navigation";
import { z } from "zod";
import { DictationExercise } from "@/features/exercises/dictation/DictationExercise";
import { loadDictationExercise } from "@/features/exercises/dictation/loader";
import { GrammarBankWorkspace } from "@/features/exercises/grammar/GrammarBankWorkspace";
import { GrammarLearnWorkspace } from "@/features/exercises/grammar/GrammarLearnWorkspace";
import { StructuredExerciseRunner } from "@/features/exercises/structured/StructuredExerciseRunner";
import { loadStructuredExercise } from "@/features/exercises/structured/loader";
import { TimedTestRunner } from "@/features/exercises/test-runner/TimedTestRunner";
import { loadActiveTimedAttempt } from "@/features/exercises/test-runner/lifecycle";
import { VocabDeckWorkspace, type VocabMode } from "@/features/exercises/vocab/VocabDeckWorkspace";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

function parseVocabMode(raw: string | undefined): VocabMode {
  if (raw === "choose-meaning" || raw === "type-word") return raw;
  return "flashcards";
}

async function resolveSiblingExerciseId(
  skillId: string,
  slug: unknown,
  exerciseType: string,
): Promise<string | null> {
  if (typeof slug !== "string" || !slug.trim()) return null;
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase
    .from("exercises")
    .select("id")
    .eq("skill_id", skillId)
    .eq("slug", slug)
    .eq("exercise_type", exerciseType)
    .eq("is_published", true)
    .maybeSingle();
  return data?.id ?? null;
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
    .select("id, skill_id, exercise_type, is_published")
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

  if (exercise.exercise_type === "grammar_lesson") {
    const linkedBankId = await resolveSiblingExerciseId(
      exercise.skill_id,
      payload.settings.linkedBankSlug,
      "grammar_bank",
    );
    return <GrammarLearnWorkspace payload={payload} linkedBankId={linkedBankId} />;
  }

  if (exercise.exercise_type === "grammar_bank") {
    const linkedLessonId = await resolveSiblingExerciseId(
      exercise.skill_id,
      payload.settings.linkedLessonSlug,
      "grammar_lesson",
    );
    return <GrammarBankWorkspace payload={payload} linkedLessonId={linkedLessonId} />;
  }

  if (exercise.exercise_type === "reading_test" || exercise.exercise_type === "listening_test") {
    const admin = getSupabaseAdminClient();
    const initialState = await loadActiveTimedAttempt(admin, {
      userId: user.id,
      exerciseId: exercise.id,
    });
    return <TimedTestRunner payload={payload} initialState={initialState} />;
  }

  return <StructuredExerciseRunner payload={payload} />;
}
