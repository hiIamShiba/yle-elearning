/**
 * Inventory & idempotent backfill for role-workspaces course placement,
 * memberships, and historical completion/review evidence.
 *
 * Usage:
 *   node --import ./scripts/content-loader.mjs --env-file-if-exists=.env.local scripts/backfill-role-workspaces.ts [--dry-run | --apply]
 */
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
// @ts-expect-error TS5097: required for the native Node entry point
import { getPublicEnv, getServerEnv } from "../src/lib/env.ts";
import type { Database, Json } from "../src/lib/supabase/database.types";

export type BackfillInventory = {
  courses: number;
  exercisesTotal: number;
  exercisesAlreadyMapped: number;
  exercisesUniquelyAttributable: number;
  exercisesAmbiguous: Array<{ id: string; slug: string; candidateCourseIds: string[] }>;
  exercisesUnmapped: Array<{ id: string; slug: string }>;
  groupsTotal: number;
  groupsAlreadyMapped: number;
  groupsAttributable: number;
  groupsAmbiguousOrUnmapped: Array<{ id: string; name: string }>;
  studentsTotal: number;
  studentsMissingEnrollment: number;
  teachersTotal: number;
  teachersMissingCourseAssignment: number;
  attemptsTotal: number;
  attemptsQualifyingLegacy: number;
  attemptsPartialLegacy: number;
};

type DbClient = SupabaseClient<Database>;

export function isQualifyingLegacyAttempt(args: {
  submittedAt: string | null;
  exerciseType: string;
  requiredItemIds: string[];
  answers: Array<{ exercise_item_id: string; response: Json; feedback: Json | null }>;
}): boolean {
  if (!args.submittedAt) return false;
  if (!args.requiredItemIds.length) return false;

  const answerByItem = new Map(args.answers.map((a) => [a.exercise_item_id, a]));

  if (args.exerciseType === "dictation") {
    return args.requiredItemIds.every((itemId) => {
      const ans = answerByItem.get(itemId);
      if (!ans) return false;
      const text =
        ans.response &&
        typeof ans.response === "object" &&
        !Array.isArray(ans.response) &&
        typeof (ans.response as Record<string, unknown>).text === "string"
          ? ((ans.response as Record<string, unknown>).text as string)
          : "";
      return text.trim().length > 0;
    });
  }

  if (args.exerciseType === "reading_test" || args.exerciseType === "listening_test") {
    // Timed tests finalize the entire paper on manual finish or expiry.
    return args.requiredItemIds.some((itemId) => answerByItem.has(itemId)) || args.answers.length > 0;
  }

  if (args.exerciseType === "vocab_deck") {
    return args.answers.length > 0;
  }

  // grammar_lesson / grammar_bank / structured: every required gradable item must have a non-empty response
  return args.requiredItemIds.every((itemId) => {
    const ans = answerByItem.get(itemId);
    if (!ans || !ans.response || typeof ans.response !== "object" || Array.isArray(ans.response)) {
      return false;
    }
    const r = ans.response as Record<string, unknown>;
    const hasOptionId = typeof r.optionId === "string" && r.optionId.trim().length > 0;
    const hasSelectedOptionId =
      typeof r.selectedOptionId === "string" && r.selectedOptionId.trim().length > 0;
    const hasText = typeof r.text === "string" && r.text.trim().length > 0;
    return hasOptionId || hasSelectedOptionId || hasText;
  });
}

export async function runRoleWorkspacesBackfill(
  db: DbClient,
  options: { apply: boolean },
): Promise<BackfillInventory> {
  const [
    coursesRes,
    courseSkillsRes,
    exercisesRes,
    itemsRes,
    groupsRes,
    assignmentsRes,
    profilesRes,
    enrollmentsRes,
    teacherCoursesRes,
    attemptsRes,
    answersRes,
    reviewsRes,
    completionsRes,
  ] = await Promise.all([
    db.from("courses").select("id, slug, name, is_published"),
    db.from("course_skills").select("course_id, skill_id"),
    db.from("exercises").select("id, slug, skill_id, course_id, exercise_type, created_by, content_revision"),
    db.from("exercise_items").select("id, exercise_id, item_kind"),
    db.from("classroom_groups").select("id, name, teacher_id, course_id"),
    db.from("classroom_assignments").select("id, group_id, exercise_id"),
    db.from("profiles").select("id, role"),
    db.from("enrollments").select("id, user_id, course_id, status"),
    db.from("teacher_courses").select("id, teacher_id, course_id"),
    db.from("attempts").select("id, user_id, exercise_id, course_id, submitted_at, is_completed, review_unlocked, exercise_version"),
    db.from("attempt_answers").select("attempt_id, exercise_item_id, response, feedback"),
    db.from("attempt_item_reviews").select("attempt_id, exercise_item_id"),
    db.from("exercise_completions").select("id, user_id, exercise_id, exercise_version, first_attempt_id"),
  ]);

  for (const res of [
    coursesRes,
    courseSkillsRes,
    exercisesRes,
    itemsRes,
    groupsRes,
    assignmentsRes,
    profilesRes,
    enrollmentsRes,
    teacherCoursesRes,
    attemptsRes,
    answersRes,
    reviewsRes,
    completionsRes,
  ]) {
    if (res.error) throw res.error;
  }

  const courses = coursesRes.data ?? [];
  const courseSkills = courseSkillsRes.data ?? [];
  const exercises = exercisesRes.data ?? [];
  const items = itemsRes.data ?? [];
  const groups = groupsRes.data ?? [];
  const assignments = assignmentsRes.data ?? [];
  const profiles = profilesRes.data ?? [];
  const enrollments = enrollmentsRes.data ?? [];
  const teacherCourses = teacherCoursesRes.data ?? [];
  const attempts = attemptsRes.data ?? [];
  const answers = answersRes.data ?? [];
  const existingReviews = reviewsRes.data ?? [];
  const existingCompletions = completionsRes.data ?? [];

  const defaultCourse =
    courses.find((c) => c.slug === "b1-preliminary") ?? (courses.length === 1 ? courses[0] : undefined);

  const coursesBySkill = new Map<string, string[]>();
  for (const cs of courseSkills) {
    const list = coursesBySkill.get(cs.skill_id) ?? [];
    list.push(cs.course_id);
    coursesBySkill.set(cs.skill_id, list);
  }

  const exerciseCourseMap = new Map<string, string>();
  const exercisesAmbiguous: BackfillInventory["exercisesAmbiguous"] = [];
  const exercisesUnmapped: BackfillInventory["exercisesUnmapped"] = [];
  let exercisesAlreadyMapped = 0;
  let exercisesUniquelyAttributable = 0;

  for (const ex of exercises) {
    if (ex.course_id) {
      exercisesAlreadyMapped += 1;
      exerciseCourseMap.set(ex.id, ex.course_id);
      continue;
    }
    const candidates = coursesBySkill.get(ex.skill_id) ?? [];
    if (candidates.length === 1) {
      exercisesUniquelyAttributable += 1;
      exerciseCourseMap.set(ex.id, candidates[0]!);
      if (options.apply) {
        const { error } = await db
          .from("exercises")
          .update({ course_id: candidates[0]! })
          .eq("id", ex.id)
          .is("course_id", null);
        if (error) throw error;
      }
    } else if (candidates.length > 1) {
      exercisesAmbiguous.push({ id: ex.id, slug: ex.slug, candidateCourseIds: candidates });
    } else {
      exercisesUnmapped.push({ id: ex.id, slug: ex.slug });
    }
  }

  const groupsAmbiguousOrUnmapped: BackfillInventory["groupsAmbiguousOrUnmapped"] = [];
  let groupsAlreadyMapped = 0;
  let groupsAttributable = 0;

  for (const group of groups) {
    if (group.course_id) {
      groupsAlreadyMapped += 1;
      continue;
    }
    const assignedCourses = [
      ...new Set(
        assignments
          .filter((a) => a.group_id === group.id)
          .map((a) => exerciseCourseMap.get(a.exercise_id))
          .filter((cid): cid is string => Boolean(cid)),
      ),
    ];
    const resolvedCourseId =
      assignedCourses.length === 1
        ? assignedCourses[0]!
        : assignedCourses.length === 0 && defaultCourse
          ? defaultCourse.id
          : null;

    if (resolvedCourseId) {
      groupsAttributable += 1;
      if (options.apply) {
        const { error } = await db
          .from("classroom_groups")
          .update({ course_id: resolvedCourseId })
          .eq("id", group.id)
          .is("course_id", null);
        if (error) throw error;
      }
    } else {
      groupsAmbiguousOrUnmapped.push({ id: group.id, name: group.name });
    }
  }

  const students = profiles.filter((p) => p.role === "student");
  const teachers = profiles.filter((p) => p.role === "teacher");

  const enrolledPairs = new Set(enrollments.map((e) => `${e.user_id}:${e.course_id}`));
  let studentsMissingEnrollment = 0;
  for (const student of students) {
    const targetCourseIds = new Set<string>();
    for (const att of attempts) {
      if (att.user_id !== student.id) continue;
      const cid = att.course_id ?? exerciseCourseMap.get(att.exercise_id);
      if (cid) targetCourseIds.add(cid);
    }
    if (targetCourseIds.size === 0 && defaultCourse) {
      targetCourseIds.add(defaultCourse.id);
    }
    const hasAnyEnrollment = enrollments.some((e) => e.user_id === student.id && e.status === "active");
    if (!hasAnyEnrollment) studentsMissingEnrollment += 1;

    if (options.apply) {
      for (const courseId of targetCourseIds) {
        if (enrolledPairs.has(`${student.id}:${courseId}`)) continue;
        const { error } = await db
          .from("enrollments")
          .upsert({ user_id: student.id, course_id: courseId, status: "active" }, { onConflict: "user_id,course_id" });
        if (error) throw error;
        enrolledPairs.add(`${student.id}:${courseId}`);
      }
    }
  }

  const teacherCoursePairs = new Set(teacherCourses.map((tc) => `${tc.teacher_id}:${tc.course_id}`));
  let teachersMissingCourseAssignment = 0;
  for (const teacher of teachers) {
    const targetCourseIds = new Set<string>();
    for (const ex of exercises) {
      if (ex.created_by !== teacher.id) continue;
      const cid = exerciseCourseMap.get(ex.id);
      if (cid) targetCourseIds.add(cid);
    }
    if (targetCourseIds.size === 0 && defaultCourse) {
      targetCourseIds.add(defaultCourse.id);
    }
    if (!teacherCourses.some((tc) => tc.teacher_id === teacher.id)) {
      teachersMissingCourseAssignment += 1;
    }

    if (options.apply) {
      for (const courseId of targetCourseIds) {
        if (teacherCoursePairs.has(`${teacher.id}:${courseId}`)) continue;
        const { error } = await db
          .from("teacher_courses")
          .upsert({ teacher_id: teacher.id, course_id: courseId }, { onConflict: "teacher_id,course_id" });
        if (error) throw error;
        teacherCoursePairs.add(`${teacher.id}:${courseId}`);
      }
    }
  }

  // Evaluate legacy attempts
  const requiredItemsByExercise = new Map<string, string[]>();
  for (const item of items) {
    if (item.item_kind !== "question" && item.item_kind !== "self_check") continue;
    const list = requiredItemsByExercise.get(item.exercise_id) ?? [];
    list.push(item.id);
    requiredItemsByExercise.set(item.exercise_id, list);
  }

  const answersByAttempt = new Map<string, typeof answers>();
  for (const ans of answers) {
    const list = answersByAttempt.get(ans.attempt_id) ?? [];
    list.push(ans);
    answersByAttempt.set(ans.attempt_id, list);
  }

  const existingReviewKeys = new Set(existingReviews.map((r) => `${r.attempt_id}:${r.exercise_item_id}`));
  const completionByKey = new Map(
    existingCompletions.map((c) => [`${c.user_id}:${c.exercise_id}:${c.exercise_version}`, c]),
  );
  const exerciseById = new Map(exercises.map((e) => [e.id, e]));
  const chronologicalAttempts = [...attempts].sort((a, b) => {
    const aTime = a.submitted_at ? Date.parse(a.submitted_at) : Number.MAX_SAFE_INTEGER;
    const bTime = b.submitted_at ? Date.parse(b.submitted_at) : Number.MAX_SAFE_INTEGER;
    if (aTime !== bTime) return aTime - bTime;
    return a.id.localeCompare(b.id);
  });

  let attemptsQualifyingLegacy = 0;
  let attemptsPartialLegacy = 0;

  for (const attempt of chronologicalAttempts) {
    const ex = exerciseById.get(attempt.exercise_id);
    const resolvedCourseId = attempt.course_id ?? exerciseCourseMap.get(attempt.exercise_id) ?? null;
    const attemptAnswers = answersByAttempt.get(attempt.id) ?? [];
    const requiredIds = requiredItemsByExercise.get(attempt.exercise_id) ?? [];

    const qualifies =
      attempt.is_completed ||
      isQualifyingLegacyAttempt({
        submittedAt: attempt.submitted_at,
        exerciseType: ex?.exercise_type ?? "dictation",
        requiredItemIds: requiredIds,
        answers: attemptAnswers,
      });

    if (qualifies) attemptsQualifyingLegacy += 1;
    else attemptsPartialLegacy += 1;

    if (options.apply) {
      const nextVersion = attempt.exercise_version || ex?.content_revision || 1;
      if (
        attempt.course_id !== resolvedCourseId ||
        attempt.is_completed !== qualifies ||
        attempt.review_unlocked !== qualifies
      ) {
        const { error } = await db
          .from("attempts")
          .update({
            course_id: resolvedCourseId,
            exercise_version: nextVersion,
            is_completed: qualifies,
            review_unlocked: qualifies,
          })
          .eq("id", attempt.id);
        if (error) throw error;
      }

      if (qualifies) {
        for (const ans of attemptAnswers) {
          if (ans.feedback === null || existingReviewKeys.has(`${attempt.id}:${ans.exercise_item_id}`)) {
            continue;
          }
          const { error: revErr } = await db.from("attempt_item_reviews").upsert(
            {
              attempt_id: attempt.id,
              exercise_item_id: ans.exercise_item_id,
              feedback: ans.feedback,
            },
            { onConflict: "attempt_id,exercise_item_id" },
          );
          if (revErr) throw revErr;
          existingReviewKeys.add(`${attempt.id}:${ans.exercise_item_id}`);
        }

        const compKey = `${attempt.user_id}:${attempt.exercise_id}:${nextVersion}`;
        const existingComp = completionByKey.get(compKey);
        if (existingComp) {
          const { error: compErr } = await db
            .from("exercise_completions")
            .update({
              course_id: resolvedCourseId,
              latest_attempt_id: attempt.id,
            })
            .eq("id", existingComp.id);
          if (compErr) throw compErr;
        } else {
          const { data: insertedComp, error: compErr } = await db
            .from("exercise_completions")
            .insert({
              user_id: attempt.user_id,
              exercise_id: attempt.exercise_id,
              course_id: resolvedCourseId,
              exercise_version: nextVersion,
              first_attempt_id: attempt.id,
              latest_attempt_id: attempt.id,
              completed_at: attempt.submitted_at ?? new Date().toISOString(),
            })
            .select("id, user_id, exercise_id, exercise_version, first_attempt_id")
            .single();
          if (compErr) throw compErr;
          if (insertedComp) completionByKey.set(compKey, insertedComp);
        }
      }
    }
  }

  return {
    courses: courses.length,
    exercisesTotal: exercises.length,
    exercisesAlreadyMapped,
    exercisesUniquelyAttributable,
    exercisesAmbiguous,
    exercisesUnmapped,
    groupsTotal: groups.length,
    groupsAlreadyMapped,
    groupsAttributable,
    groupsAmbiguousOrUnmapped,
    studentsTotal: students.length,
    studentsMissingEnrollment,
    teachersTotal: teachers.length,
    teachersMissingCourseAssignment,
    attemptsTotal: attempts.length,
    attemptsQualifyingLegacy,
    attemptsPartialLegacy,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const dryRun = !apply;
  if (args.some((arg) => arg !== "--apply" && arg !== "--dry-run")) {
    throw new Error("Usage: backfill-role-workspaces.ts [--dry-run | --apply]");
  }

  const pub = getPublicEnv();
  const env = getServerEnv();
  const db = createClient<Database>(pub.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const summary = await runRoleWorkspacesBackfill(db, { apply: !dryRun });
  console.log(JSON.stringify({ mode: dryRun ? "dry-run" : "apply", ...summary }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
