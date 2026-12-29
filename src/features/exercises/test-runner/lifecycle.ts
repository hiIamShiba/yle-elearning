import { z } from "zod";
import { itemAnswerKeySchema } from "@/features/exercises/contracts/schemas";
import { gradeStructuredSubmission } from "@/features/exercises/grading/grade-item";
import {
  resolveDigitalListeningStartConfig,
  type ResolvedDigitalListeningConfig,
} from "@/features/exercises/listening/start-config";
import { loadStructuredReviewContexts, reviewItemColumns } from "@/features/learning/review-context-loader";
import {
  resolveMaxDurationMinutes,
  validateTestDurationMinutes,
} from "@/features/exercises/test-runner/constants";
import {
  mapRpcAnswers,
  parseListeningCheckpoint,
  readFinalizedReceipt,
  toRpcAnswerEntries,
} from "@/features/exercises/test-runner/rpc-helpers";
import type {
  ActiveTimedAttempt,
  FinalizedTimedTestResult,
  FinalizeTimedTestResult,
  PartScoreSummary,
  SaveTimedAnswersResult,
  SavedTestResponse,
  StartTimedTestResult,
  TimedTestInitialState,
} from "@/features/exercises/test-runner/types";
import type { Json } from "@/lib/supabase/database.types";
import type { getSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof getSupabaseAdminClient>;

const EXERCISE_UPDATED_NOTICE = "This exercise was updated after your attempt started. Start a new attempt.";
const unavailableAttempt = {
  ok: false,
  superseded: true,
  error: "Attempt unavailable. Reloading the current test.",
} as const;

function hasCommittedResponse(response: SavedTestResponse | undefined): boolean {
  return Boolean(response?.optionId?.trim() || response?.text?.trim());
}

function readActiveAttempt(payload: Record<string, unknown>, attemptId: string, nowOverride?: Date): ActiveTimedAttempt {
  const isDigitalListening = payload.digitalListening === true;
  return {
    attemptId,
    digitalReading: payload.digitalReading === true,
    expired: !isDigitalListening && payload.status === "expired_pending",
    ...(isDigitalListening
      ? {
          digitalListening: true,
          listeningCheckpoint: parseListeningCheckpoint(payload.checkpoint),
        }
      : {}),
    startedAt: String(payload.startedAt),
    serverNow: (nowOverride ?? new Date()).toISOString(),
    expiresAt: isDigitalListening ? null : payload.expiresAt ? String(payload.expiresAt) : null,
    durationMinutes: isDigitalListening
      ? null
      : typeof payload.durationMinutes === "number"
        ? payload.durationMinutes
        : null,
    answers: mapRpcAnswers(payload.answers),
  };
}

// Publication can race the initial paper read or the start RPC. Check the
// version actually assigned to the attempt before exposing it to the runner.
async function checkAttemptRevision(admin: AdminClient, attemptId: string, userId: string, revision: number) {
  const { data, error } = await admin
    .from("attempts")
    .select("exercise_version")
    .eq("id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return "error";
  return data?.exercise_version === revision ? "current" : "superseded";
}

export async function loadActiveTimedAttempt(
  admin: AdminClient,
  args: { userId: string; exerciseId: string; expectedRevision: number; assignmentId?: string | null },
  nowOverride?: Date,
): Promise<TimedTestInitialState> {
  const nowIso = nowOverride?.toISOString() ?? null;
  const { data, error } = await admin.rpc("load_active_timed_attempt", {
    p_user_id: args.userId,
    p_exercise_id: args.exerciseId,
    p_assignment_id: args.assignmentId ?? (null as unknown as string),
    ...(nowIso ? { p_now: nowIso } : {}),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { status: "setup" };
  }

  const payload = data as Record<string, unknown>;
  if (payload.status === "none") {
    return { status: "setup" };
  }
  if (payload.status === "superseded") {
    return { status: "setup", notice: EXERCISE_UPDATED_NOTICE };
  }

  const attemptId = String(payload.attemptId ?? "");
  if (payload.status === "expired_pending" && attemptId && payload.digitalReading !== true && payload.digitalListening !== true) {
    const finalized = await finalizeTimedAttempt(
      admin,
      {
        attemptId,
        userId: args.userId,
        reason: "expired",
      },
      nowOverride,
    );
    if (finalized.ok) {
      return { status: "expired_finalized", result: finalized };
    }
    return { status: "setup" };
  }

  if ((payload.status === "active" || payload.status === "expired_pending") && attemptId) {
    const revision = await checkAttemptRevision(admin, attemptId, args.userId, args.expectedRevision);
    if (revision === "error") return { status: "setup", notice: "Could not resume the test. Please try again." };
    if (revision === "superseded") {
      return { status: "setup", notice: "This test has changed. Start again to load the latest questions." };
    }
    return { status: "active", attempt: readActiveAttempt(payload, attemptId, nowOverride) };
  }

  return { status: "setup" };
}

export type DigitalListeningStartConfig = ResolvedDigitalListeningConfig;

export async function startTimedAttempt(
  admin: AdminClient,
  args: {
    userId: string;
    exerciseId: string;
    assignmentId?: string | null;
    durationMinutes: number | null;
    expectedRevision: number;
    resolveReadingMode?: (exerciseId: string) => Promise<"digital" | "generic" | "invalid">;
    ownerId?: string | null;
    legacyOnly?: boolean;
    digitalListeningOnly?: boolean;
    resolveDigitalListening?: (exerciseId: string) => Promise<DigitalListeningStartConfig>;
  },
  nowOverride?: Date,
): Promise<StartTimedTestResult> {
  const { data: exercise, error: exerciseError } = await admin
    .from("exercises")
    .select("id, slug, title, instructions, difficulty, course_id, exercise_type, settings, is_published, content_revision")
    .eq("id", args.exerciseId)
    .maybeSingle();

  if (
    exerciseError ||
    !exercise ||
    !exercise.is_published ||
    (args.digitalListeningOnly && exercise.exercise_type !== "listening_test") ||
    !exercise.course_id ||
    (exercise.exercise_type !== "reading_test" && exercise.exercise_type !== "listening_test")
  ) {
    return { ok: false, error: "Exercise unavailable." };
  }

  const { data: enrollment } = await admin
    .from("enrollments")
    .select("id")
    .eq("user_id", args.userId)
    .eq("course_id", exercise.course_id)
    .eq("status", "active")
    .maybeSingle();
  if (!enrollment) {
    return { ok: false, error: "You are not enrolled in this course." };
  }

  if (exercise.content_revision !== args.expectedRevision) {
    return { ok: false, superseded: true, error: EXERCISE_UPDATED_NOTICE };
  }

  const settings =
    exercise.settings && typeof exercise.settings === "object" && !Array.isArray(exercise.settings)
      ? (exercise.settings as Record<string, unknown>)
      : {};

  let digitalConfig: DigitalListeningStartConfig = { enabled: false };
  if (exercise.exercise_type === "listening_test") {
    digitalConfig = args.resolveDigitalListening
      ? await args.resolveDigitalListening(args.exerciseId)
      : await resolveDigitalListeningStartConfig(admin, {
          exerciseId: exercise.id,
          slug: exercise.slug,
          title: exercise.title,
          instructions: exercise.instructions,
          difficulty: exercise.difficulty,
          settings,
          ownerId: args.ownerId ?? null,
        });
    if (!digitalConfig.enabled && digitalConfig.error) {
      return { ok: false, error: digitalConfig.error };
    }
    if (args.digitalListeningOnly && !digitalConfig.enabled) {
      return { ok: false, superseded: true, error: "Listening mode changed. Reload the test." };
    }
    if (digitalConfig.enabled && args.legacyOnly) {
      return {
        ok: false,
        superseded: true,
        error: "This listening paper uses the digital Listening workspace. Reloading the test.",
      };
    }
  }

  if (!digitalConfig.enabled && args.durationMinutes !== null) {
    const maxAllowed = resolveMaxDurationMinutes(settings);
    const valid = validateTestDurationMinutes(args.durationMinutes, maxAllowed);
    if (!valid.ok) {
      return { ok: false, error: valid.error };
    }
  }

  const mode = exercise.exercise_type === "reading_test" && args.resolveReadingMode
    ? await args.resolveReadingMode(exercise.id)
    : "generic";
  if (mode === "invalid") {
    return { ok: false, error: "This Reading paper is incomplete. Please notify your teacher." };
  }

  const nowIso = nowOverride?.toISOString() ?? null;
  const { data, error } = await admin.rpc("start_timed_attempt", {
    p_digital_reading: mode === "digital",
    p_expected_revision: args.expectedRevision,
    p_user_id: args.userId,
    p_exercise_id: args.exerciseId,
    p_assignment_id: args.assignmentId ?? (null as unknown as string),
    p_duration_minutes: (digitalConfig.enabled ? null : args.durationMinutes) ?? (null as unknown as number),
    ...(digitalConfig.enabled
      ? {
          p_digital_listening: true,
          p_media_sequence: digitalConfig.mediaSequence,
          p_initial_media_asset_id: digitalConfig.initialMediaAssetId,
          p_initial_item_id: digitalConfig.initialItemId ?? (null as unknown as string),
          p_owner_id: digitalConfig.ownerId ?? (null as unknown as string),
        }
      : {}),
    ...(nowIso ? { p_now: nowIso } : {}),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "Could not start the test. Please try again." };
  }

  const payload = data as Record<string, unknown>;
  if (payload.status === "superseded") {
    return { ok: false, superseded: true, error: EXERCISE_UPDATED_NOTICE };
  }
  const attemptId = String(payload.attemptId ?? "");
  if (!attemptId) {
    return { ok: false, error: "Could not start the test." };
  }

  const revision = await checkAttemptRevision(admin, attemptId, args.userId, args.expectedRevision);
  if (revision === "error") return { ok: false, error: "Could not start the test. Please try again." };
  if (revision === "superseded") {
    return { ok: false, superseded: true, error: EXERCISE_UPDATED_NOTICE };
  }

  if (args.digitalListeningOnly && payload.digitalListening !== true) {
    return { ok: false, superseded: true, error: "Reload to resume the existing timed test." };
  }
  if (args.digitalListeningOnly && !parseListeningCheckpoint(payload.checkpoint)) {
    return { ok: false, error: "Could not restore the Listening checkpoint. Please try again." };
  }

  if (payload.status === "expired_pending" && payload.digitalReading !== true && payload.digitalListening !== true) {
    const finalized = await finalizeTimedAttempt(
      admin,
      { attemptId, userId: args.userId, reason: "expired" },
      nowOverride,
    );
    if (!finalized.ok) return finalized;
    return { ok: true, state: { status: "expired_finalized", result: finalized } };
  }

  return {
    ok: true,
    state: {
      status: "active",
      attempt: readActiveAttempt(payload, attemptId, nowOverride),
    },
  };
}

export async function saveTimedAttemptAnswers(
  admin: AdminClient,
  args: {
    attemptId: string;
    userId: string;
    responses: Array<{ exerciseItemId: string; expected?: SavedTestResponse; optionId?: string; text?: string }>;
  },
  nowOverride?: Date,
): Promise<SaveTimedAnswersResult> {
  const payloadAnswers = toRpcAnswerEntries(args.responses);

  const nowIso = nowOverride?.toISOString() ?? null;
  const { data, error } = await admin.rpc("save_timed_attempt_answers", {
    p_attempt_id: args.attemptId,
    p_user_id: args.userId,
    p_answers: payloadAnswers as Json,
    ...(nowIso ? { p_now: nowIso } : {}),
  });

  const result = data && typeof data === "object" && !Array.isArray(data) ? data : null;
  if (error || !result || result.status === "attempt_unavailable") {
    // The service-only RPC rejects foreign attempts but reports deleted ones.
    // Use the same owner-scoped lookup for both, without delaying successful saves.
    const { data: owned, error: lookupError } = await admin
      .from("attempts")
      .select("id")
      .eq("id", args.attemptId)
      .eq("user_id", args.userId)
      .maybeSingle();
    if (!lookupError && !owned) return unavailableAttempt;
    return { ok: false, error: "Could not save your answers." };
  }

  if (result.status === "already_finalized") {
    const receipt = await readFinalizedReceipt(admin, args.attemptId, args.userId);
    if (receipt) {
      return { ok: true, status: "already_finalized", result: receipt };
    }
    return { ok: false, error: "Attempt already submitted." };
  }

  if (result.status === "expired") {
    if (result.digitalReading === true) {
      return { ok: true, status: "expired", answers: mapRpcAnswers(result.answers) };
    }
    return { ok: true, status: "expired" };
  }

  if (result.status === "locked") {
    return {
      ok: true,
      status: "locked",
      lockedAt: String(result.lockedAt ?? new Date().toISOString()),
      answers: mapRpcAnswers(result.answers),
    };
  }

  if (result.status === "superseded") {
    return { ok: false, superseded: true, error: EXERCISE_UPDATED_NOTICE };
  }

  if (result.status === "conflict") {
    return {
      ok: false,
      conflict: true,
      error:
        typeof result.error === "string" && result.error.trim()
          ? result.error
          : "Each option can only be used once in this part.",
      answers: mapRpcAnswers(result.answers),
    };
  }

  return { ok: true, status: "saved", savedAt: String(result.savedAt ?? new Date().toISOString()) };
}

export async function finalizeTimedAttempt(
  admin: AdminClient,
  args: {
    attemptId: string;
    userId: string;
    reviewedAnswers?: Array<{ exerciseItemId: string; optionId?: string; text?: string }>;
    responses?: Array<{ exerciseItemId: string; expected?: SavedTestResponse; optionId?: string; text?: string }>;
    reason: "manual" | "expired";
  },
  nowOverride?: Date,
): Promise<FinalizeTimedTestResult> {
  const existingReceipt = await readFinalizedReceipt(admin, args.attemptId, args.userId);
  if (existingReceipt) return existingReceipt;

  const { data: attemptRow, error: attemptError } = await admin
    .from("attempts")
    .select("id, exercise_id, course_id, assignment_id, started_at, expires_at, submitted_at, exercise_version, metadata")
    .eq("id", args.attemptId)
    .eq("user_id", args.userId)
    .maybeSingle();

  if (attemptError) {
    return { ok: false, error: "Attempt unavailable." };
  }
  if (!attemptRow) return unavailableAttempt;

  const meta =
    attemptRow.metadata && typeof attemptRow.metadata === "object" && !Array.isArray(attemptRow.metadata)
      ? (attemptRow.metadata as Record<string, unknown>)
      : {};
  if (meta.runner !== "timed_test") {
    return { ok: false, error: "Attempt unavailable." };
  }
  if (meta.digitalReading === true && args.reason === "expired") {
    return { ok: false, error: "Submit the test to finish your Reading attempt." };
  }

  const { data: exMeta } = await admin
    .from("exercises")
    .select("course_id, content_revision, is_published")
    .eq("id", attemptRow.exercise_id)
    .maybeSingle();

  if (!exMeta || !exMeta.is_published || !exMeta.course_id) {
    return { ok: false, error: "Exercise unavailable." };
  }
  if (attemptRow.exercise_version !== null && exMeta.content_revision !== attemptRow.exercise_version) {
    return { ok: false, superseded: true, error: EXERCISE_UPDATED_NOTICE };
  }

  const { data: enrollment } = await admin
    .from("enrollments")
    .select("id")
    .eq("user_id", args.userId)
    .eq("course_id", exMeta.course_id)
    .eq("status", "active")
    .maybeSingle();
  if (!enrollment) {
    return { ok: false, error: "Course enrollment is no longer active." };
  }

  const isDigitalListening = meta.digitalListening === true;
  if (isDigitalListening) {
    const { data: checkpoint } = await admin
      .from("listening_attempt_checkpoints")
      .select("phase, locked_at")
      .eq("attempt_id", args.attemptId)
      .maybeSingle();
    if (!checkpoint || checkpoint.phase !== "locked" || !checkpoint.locked_at) {
      return { ok: false, error: "Please wait until the recording ends before submitting." };
    }
  }

  const nowMs = nowOverride ? nowOverride.getTime() : Date.now();
  const deadlineMs = attemptRow.expires_at ? Date.parse(attemptRow.expires_at) : NaN;
  const isActuallyExpired =
    !isDigitalListening &&
    Boolean(attemptRow.expires_at && (meta.digitalReading === true ? nowMs >= deadlineMs : nowMs > deadlineMs));
  if (args.reason === "expired" && !isActuallyExpired) {
    return { ok: false, error: "Only an elapsed timed deadline can trigger expiry." };
  }

  let effectiveReason: "manual" | "expired" = isActuallyExpired ? "expired" : "manual";

  if (isDigitalListening && args.responses && args.responses.length > 0) {
    return {
      ok: false,
      error: "Listening answers are locked and cannot be replaced during submission.",
    };
  }

  // Digital Listening grades strictly from the locked DB snapshot; replacement payloads are rejected above.
  if (!isDigitalListening && args.responses?.length && effectiveReason === "manual") {
    const saveRes = await saveTimedAttemptAnswers(
      admin,
      {
        attemptId: args.attemptId,
        userId: args.userId,
        responses: args.responses,
      },
      nowOverride,
    );
    if (!saveRes.ok) {
      return saveRes;
    }
    if (saveRes.status === "already_finalized") {
      return saveRes.result;
    }
    if (saveRes.status === "expired") {
      effectiveReason = "expired";
    }
  }

  const [{ data: items, error: itemsError }, { data: keys, error: keyError }] = await Promise.all([
    admin
      .from("exercise_items")
      .select(reviewItemColumns)
      .eq("exercise_id", attemptRow.exercise_id)
      .order("position")
      .order("id"),
    admin
      .from("answer_keys")
      .select("exercise_item_id, answer, scoring_config, exercise_items!inner(exercise_id)")
      .eq("exercise_items.exercise_id", attemptRow.exercise_id),
  ]);

  if (itemsError || keyError || !items?.length || !keys) {
    return { ok: false, error: "Exercise unavailable. Please notify your teacher." };
  }

  const keyMap = new Map(keys.map((entry) => [entry.exercise_item_id, entry]));
  const gradableItems: Array<{
    id: string;
    itemKind: "question" | "self_check";
    answerKey: z.infer<typeof itemAnswerKeySchema>;
  }> = [];

  for (const item of items) {
    if (item.item_kind !== "question" && item.item_kind !== "self_check") continue;
    const key = keyMap.get(item.id);
    const parsedKey = key
      ? itemAnswerKeySchema.safeParse({ answer: key.answer, scoringConfig: key.scoring_config })
      : null;
    if (!parsedKey?.success) {
      return { ok: false, error: "Exercise unavailable. Please notify your teacher." };
    }
    gradableItems.push({
      id: item.id,
      itemKind: item.item_kind,
      answerKey: parsedKey.data,
    });
  }

  const expectedSnapshot = items.map((item) => {
    const key = keyMap.get(item.id);
    return {
      id: item.id,
      kind: item.item_kind,
      answer: key?.answer ?? null,
      config: key?.scoring_config ?? null,
    };
  });

  const reviewContexts = await loadStructuredReviewContexts(admin, attemptRow.exercise_id, items);
  for (let pass = 0; pass < 2; pass += 1) {
    const { data: persistedRows, error: persistedError } = await admin
      .from("attempt_answers")
      .select("exercise_item_id, response, answered_at")
      .eq("attempt_id", args.attemptId)
      .order("answered_at", { ascending: false });

    if (persistedError || !persistedRows) {
      return { ok: false, error: "Could not read saved answers." };
    }

    const expectedLatestSave = persistedRows[0]?.answered_at ?? null;
    const savedMap = new Map<string, { response: SavedTestResponse; answeredAt: string }>();
    for (const row of persistedRows) {
      const respObj =
        row.response && typeof row.response === "object" && !Array.isArray(row.response)
          ? (row.response as SavedTestResponse)
          : {};
      savedMap.set(row.exercise_item_id, { response: respObj, answeredAt: row.answered_at });
    }

    // A different tab can change the reviewed answers even when there is nothing left to save.
    if (args.reviewedAnswers && effectiveReason === "manual" && !isDigitalListening) {
      const reviewed = new Map(args.reviewedAnswers.map((entry) => [entry.exerciseItemId, entry]));
      const changed = gradableItems.some(({ id }) => {
        const saved = savedMap.get(id)?.response;
        const seen = reviewed.get(id);
        return saved?.optionId !== seen?.optionId || saved?.text !== seen?.text;
      });
      if (changed) {
        return {
          ok: false, conflict: true,
          error: "Another tab changed these answers. Review the saved answers before trying again.",
          answers: Object.fromEntries(Array.from(savedMap, ([id, row]) => [id, row.response])),
        };
      }
    }

    let answeredCount = 0;
    let unansweredCount = 0;
    const structuredResponses = gradableItems.map((item) => {
      const saved = savedMap.get(item.id)?.response;
      if (hasCommittedResponse(saved)) {
        answeredCount += 1;
      } else {
        unansweredCount += 1;
      }
      return {
        exerciseItemId: item.id,
        ...(saved?.optionId !== undefined ? { optionId: saved.optionId } : {}),
        ...(saved?.text !== undefined ? { text: saved.text } : {}),
      };
    });

    const graded = gradeStructuredSubmission({
      items: gradableItems,
      responses: structuredResponses,
    });

    let partScores: PartScoreSummary[] | undefined;
    if (isDigitalListening) {
      const { data: partRows } = await admin
        .from("exercise_parts")
        .select("id, part_key, position, title")
        .eq("exercise_id", attemptRow.exercise_id)
        .order("position");
      if (partRows?.length) {
        const partByItemId = new Map(items.map((item) => [item.id, item.part_id]));
        const correctByPart = new Map<string, number>();
        const totalByPart = new Map<string, number>();
        for (const gradedItem of graded.items) {
          const partId = partByItemId.get(gradedItem.exerciseItemId);
          if (!partId) continue;
          totalByPart.set(partId, (totalByPart.get(partId) ?? 0) + 1);
          if (gradedItem.isCorrect) {
            correctByPart.set(partId, (correctByPart.get(partId) ?? 0) + 1);
          }
        }
        partScores = partRows.map((part) => ({
          partId: part.id,
          partKey: part.part_key,
          position: part.position,
          title: part.title,
          correct: correctByPart.get(part.id) ?? 0,
          total: totalByPart.get(part.id) ?? 0,
        }));
      }
    }

    const resultPayload: FinalizedTimedTestResult = {
      ok: true,
      ...(meta.digitalReading === true ? { digitalReading: true } : {}),
      ...(isDigitalListening ? { digitalListening: true } : {}),
      ...(partScores ? { partScores } : {}),
      attemptId: args.attemptId,
      finalizationReason: effectiveReason,
      score: graded.score,
      maxScore: graded.maxScore,
      answeredCount,
      unansweredCount,
      items: graded.items,
    };

    const pAnswers = graded.items.map((gradedItem) => {
      const saved = savedMap.get(gradedItem.exerciseItemId);
      const responseJson: Json = saved
        ? {
            ...(saved.response.optionId !== undefined ? { optionId: saved.response.optionId } : {}),
            ...(saved.response.text !== undefined ? { text: saved.response.text } : {}),
          }
        : {};
      return {
        exercise_item_id: gradedItem.exerciseItemId,
        response: responseJson,
        answered_at: saved?.answeredAt ?? attemptRow.started_at,
        score: gradedItem.score,
        is_correct: gradedItem.isCorrect,
        feedback: { ...gradedItem.feedback, context: reviewContexts.get(gradedItem.exerciseItemId) },
      };
    });

    const nowIso = nowOverride?.toISOString() ?? null;
    const { data: committed, error: commitError } = await admin.rpc("commit_timed_attempt_finalization", {
      p_attempt_id: args.attemptId,
      p_user_id: args.userId,
      p_expected: expectedSnapshot as Json,
      p_answers: pAnswers as Json,
      p_score: graded.score,
      p_max_score: graded.maxScore,
      p_result: resultPayload as Json,
      p_finalization_reason: args.reason,
      ...(expectedLatestSave ? { p_expected_latest_save: expectedLatestSave } : {}),
      ...(nowIso ? { p_now: nowIso } : {}),
    });

    if (!commitError && committed && typeof committed === "object" && !Array.isArray(committed)) {
      const committedObj = committed as Record<string, unknown>;
      if (committedObj.status === "superseded") {
        return { ok: false, superseded: true, error: EXERCISE_UPDATED_NOTICE };
      }
      if (committedObj.status === "attempt_unavailable") {
        return unavailableAttempt;
      }
      return committed as unknown as FinalizedTimedTestResult;
    }

    const msg = commitError?.message ?? "";
    if (msg.includes("answers_changed_retry") && pass === 0) {
      continue;
    }

    const fallbackReceipt = await readFinalizedReceipt(admin, args.attemptId, args.userId);
    if (fallbackReceipt) return fallbackReceipt;
    return { ok: false, error: "Could not finalize your test. Please try again." };
  }

  return { ok: false, error: "Could not finalize your test. Please try again." };
}
