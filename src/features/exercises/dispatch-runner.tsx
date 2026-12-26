import { notFound } from "next/navigation";
import { z } from "zod";
import { DictationExercise } from "@/features/exercises/dictation/DictationExercise";
import { loadDictationExercise } from "@/features/exercises/dictation/loader";
import { getPracticeAvailability } from "@/features/exercises/dictation/practice/loader";
import { PracticeExercise } from "@/features/exercises/dictation/practice/PracticeExercise";
import {
  GrammarBankWorkspace,
  type StructuredDraftState,
} from "@/features/exercises/grammar/GrammarBankWorkspace";
import { GrammarLearnWorkspace } from "@/features/exercises/grammar/GrammarLearnWorkspace";
import { resolveReadingRollout } from "@/features/exercises/reading/rollout";
import { StructuredExerciseRunner } from "@/features/exercises/structured/StructuredExerciseRunner";
import {
  loadStructuredExercise,
  loadVocabWorkspaceMeta,
} from "@/features/exercises/structured/loader";
import { DigitalListeningRunner } from "@/features/exercises/listening/DigitalListeningRunner";
import { buildListeningPaperModel } from "@/features/exercises/listening/presentation";
import { isDigitalListeningEnabled } from "@/features/exercises/listening/rollout";
import { selectListeningRunnerBranch } from "@/features/exercises/listening/runner-routing";
import { loadActiveTimedAttempt } from "@/features/exercises/test-runner/lifecycle";
import { TimedTestRunner } from "@/features/exercises/test-runner/TimedTestRunner";
import { VocabDeckWorkspace, type VocabMode } from "@/features/exercises/vocab/VocabDeckWorkspace";
import { getProfile } from "@/lib/auth/get-profile";
import { getUser } from "@/lib/auth/get-user";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

function parseVocabMode(raw: string | undefined): VocabMode {
  if (raw === "choose-meaning" || raw === "type-word") return raw;
  return "flashcards";
}

const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

async function loadLearnerName(): Promise<string> {
  const profile = await getProfile();
  const displayName = profile?.display_name?.trim();
  if (displayName && !uuidPattern.test(displayName)) return displayName;

  const user = await getUser();
  const emailName = user?.email?.split("@", 1)[0]?.trim();
  return emailName && !uuidPattern.test(emailName) ? emailName : "Student";
}

async function resolveSiblingExerciseId(
  courseId: string,
  skillId: string,
  slug: unknown,
  exerciseType: string,
): Promise<string | null> {
  if (typeof slug !== "string" || !slug.trim()) return null;
  const supabase = await getSupabaseServerClient();
  const { data } = await supabase
    .from("exercises")
    .select("id")
    .eq("course_id", courseId)
    .eq("skill_id", skillId)
    .eq("slug", slug)
    .eq("exercise_type", exerciseType)
    .eq("is_published", true)
    .maybeSingle();
  return data?.id ?? null;
}

export async function renderExerciseRunner(args: {
  userId: string;
  exerciseId: string;
  assignmentId?: string | null;
  modeParam?: string;
  reviewAttemptId?: string;
}) {
  if (!z.uuid().safeParse(args.exerciseId).success) notFound();

  const supabase = await getSupabaseServerClient();
  const { data: exercise, error } = await supabase
    .from("exercises")
    .select("id, course_id, skill_id, exercise_type, is_published, content_revision, title, instructions")
    .eq("id", args.exerciseId)
    .maybeSingle();

  if (error || !exercise || !exercise.is_published || !exercise.course_id) notFound();

  const admin = getSupabaseAdminClient();
  const reviewQuery = supabase
    .from("attempts")
    .select("id")
    .eq("user_id", args.userId)
    .eq("exercise_id", exercise.id)
    .eq("exercise_version", exercise.content_revision)
    .eq("is_completed", true)
    .eq("review_unlocked", true)
    .not("submitted_at", "is", null)
    .order("submitted_at", { ascending: false })
    .order("id")
    .limit(1);
  const previousReview = (args.assignmentId
    ? reviewQuery.eq("assignment_id", args.assignmentId)
    : reviewQuery).maybeSingle().then(({ data }) => data?.id ?? null);

  if (exercise.exercise_type === "dictation") {
    const study = args.assignmentId ? null : await getPracticeAvailability([exercise.id]);
    if (study?.has(exercise.id)) {
      return <PracticeExercise
        key={`${exercise.id}:${exercise.content_revision}:${args.reviewAttemptId ?? "practice"}`}
        payload={{ exerciseId: exercise.id, title: exercise.title, instructions: exercise.instructions }}
        startWithoutPreview={args.modeParam === "dictation"}
        reviewAttemptId={args.reviewAttemptId}
        previousReviewAttemptId={await previousReview}
      />;
    }
    const [payload, previousReviewAttemptId] = await Promise.all([loadDictationExercise(args.exerciseId), previousReview]);
    return (
      <DictationExercise
        payload={payload}
        assignmentId={args.assignmentId ?? undefined}
        userId={args.userId}
        previousReviewAttemptId={previousReviewAttemptId}
      />
    );
  }

  if (exercise.exercise_type === "vocab_deck") {
    const mode = parseVocabMode(args.modeParam);
    if (mode === "flashcards") {
      const [payload, previousReviewAttemptId] = await Promise.all([
        loadStructuredExercise(args.exerciseId), previousReview,
      ]);
      return (
        <VocabDeckWorkspace
          key={`${exercise.id}:${mode}`}
          payload={payload}
          initialMode="flashcards"
          assignmentId={args.assignmentId ?? null}
          previousReviewAttemptId={previousReviewAttemptId}
        />
      );
    }

    const [vocabMeta, previousReviewAttemptId] = await Promise.all([
      loadVocabWorkspaceMeta(args.exerciseId), previousReview,
    ]);

    return (
      <VocabDeckWorkspace
        key={`${exercise.id}:${mode}`}
        vocabMeta={vocabMeta}
        initialMode={mode}
        assignmentId={args.assignmentId ?? null}
        previousReviewAttemptId={previousReviewAttemptId}
      />
    );
  }

  const [payload, previousReviewAttemptId] = await Promise.all([
    loadStructuredExercise(args.exerciseId), previousReview,
  ]);

  if (exercise.exercise_type === "reading_test" || exercise.exercise_type === "listening_test") {
    const initialState = await loadActiveTimedAttempt(admin, {
      expectedRevision: exercise.content_revision,
      userId: args.userId,
      exerciseId: exercise.id,
      assignmentId: args.assignmentId ?? null,
    });
    if (exercise.exercise_type === "listening_test") {
      const route = selectListeningRunnerBranch({
        initialState,
        enabled: isDigitalListeningEnabled(payload.slug),
        built: buildListeningPaperModel(payload),
      });

      if (route.kind === "missing_audio") {
        return (
          <section className="mx-auto my-8 max-w-xl space-y-3 rounded-lg border border-destructive/40 bg-card p-6">
            <h1 className="text-xl font-bold">{payload.title}</h1>
            <p role="alert" className="text-sm text-destructive">
              {route.message}
            </p>
          </section>
        );
      }

      if (route.kind === "digital") {
        return (
          <DigitalListeningRunner
            userId={args.userId}
            learnerLabel={await loadLearnerName()}
            paperRevision={exercise.content_revision}
            model={route.model}
            initialAttempt={route.initialAttempt}
            assignmentId={args.assignmentId ?? null}
          />
        );
      }

      return (
        <TimedTestRunner
          paperRevision={exercise.content_revision}
          payload={payload}
          initialState={initialState}
          assignmentId={args.assignmentId ?? null}
          previousReviewAttemptId={previousReviewAttemptId}
        />
      );
    }

    const { layout, startMode } = resolveReadingRollout(payload);
    const digitalStart = startMode === "digital";
    const digitalResume = initialState.status === "active" && initialState.attempt.digitalReading;
    if ((initialState.status === "setup" && layout === "invalid") ||
        (digitalResume && layout !== "digital")) {
      return <p role="alert">This Reading paper is incomplete. Please ask your teacher to check it.</p>;
    }
    const learnerName = digitalStart || digitalResume ? await loadLearnerName() : undefined;
    return (
      <TimedTestRunner
        digitalStart={digitalStart}
        learnerName={learnerName}
        paperRevision={exercise.content_revision}
        payload={payload}
        initialState={initialState}
        assignmentId={args.assignmentId ?? null}
        previousReviewAttemptId={previousReviewAttemptId}
      />
    );
  }

  if (exercise.exercise_type === "grammar_lesson") {
    const linkedBankId = await resolveSiblingExerciseId(
      exercise.course_id,
      exercise.skill_id,
      payload.settings.linkedBankSlug,
      "grammar_bank",
    );
    return (
      <GrammarLearnWorkspace
        payload={payload}
        linkedBankId={linkedBankId}
        assignmentId={args.assignmentId ?? null}
        previousReviewAttemptId={previousReviewAttemptId}
      />
    );
  }

  if (exercise.exercise_type === "grammar_bank") {
    const [linkedLessonId, draftRes] = await Promise.all([
      resolveSiblingExerciseId(
        exercise.course_id,
        exercise.skill_id,
        payload.settings.linkedLessonSlug,
        "grammar_lesson",
      ),
      admin.rpc("load_active_structured_attempt", {
        p_user_id: args.userId,
        p_exercise_id: exercise.id,
        p_assignment_id: args.assignmentId ?? (null as unknown as string),
      }),
    ]);

    const rawDraft =
      draftRes.data && typeof draftRes.data === "object" && !Array.isArray(draftRes.data)
        ? (draftRes.data as StructuredDraftState)
        : ({ status: "none" } as const);

    return (
      <GrammarBankWorkspace
        payload={payload}
        linkedLessonId={linkedLessonId}
        initialDraft={rawDraft}
        assignmentId={args.assignmentId ?? null}
        previousReviewAttemptId={previousReviewAttemptId}
      />
    );
  }

  return <StructuredExerciseRunner payload={payload} assignmentId={args.assignmentId ?? null} />;
}
