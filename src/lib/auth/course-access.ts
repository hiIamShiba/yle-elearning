import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import type { Role } from "@/types/common";

export type CourseActor = {
  id: string;
  role: Role | string;
};

type DbClient = SupabaseClient<Database>;

/**
 * Returns all course IDs an actor may open in their role workspace:
 * - admin: all courses
 * - teacher: courses assigned via `teacher_courses`
 * - student: courses with an active row in `enrollments`
 */
export async function getAuthorizedCourseIds(
  actor: CourseActor,
  db: DbClient = getSupabaseAdminClient(),
): Promise<string[]> {
  if (actor.role === "admin") {
    const { data, error } = await db.from("courses").select("id");
    if (error) throw new Error("Courses could not be loaded.");
    return (data ?? []).map((row) => row.id);
  }

  if (actor.role === "teacher") {
    const { data, error } = await db
      .from("teacher_courses")
      .select("course_id")
      .eq("teacher_id", actor.id);
    if (error) throw new Error("Teacher course assignments could not be loaded.");
    return (data ?? []).map((row) => row.course_id);
  }

  if (actor.role === "student") {
    const { data, error } = await db
      .from("enrollments")
      .select("course_id")
      .eq("user_id", actor.id)
      .eq("status", "active");
    if (error) throw new Error("Course enrollments could not be loaded.");
    return (data ?? []).map((row) => row.course_id);
  }

  return [];
}

/** True when `actor` is an admin or a teacher assigned to `courseId`. */
export async function canStaffManageCourse(
  actor: CourseActor,
  courseId: string | null | undefined,
  db: DbClient = getSupabaseAdminClient(),
): Promise<boolean> {
  if (actor.role === "admin") return true;
  if (actor.role !== "teacher" || !courseId) return false;

  const { data, error } = await db
    .from("teacher_courses")
    .select("id")
    .eq("teacher_id", actor.id)
    .eq("course_id", courseId)
    .maybeSingle();

  if (error) return false;
  return Boolean(data);
}

/**
 * True when `actor` may open a course's learning material:
 * - admin: always
 * - assigned teacher: always (including drafts)
 * - student: only when `isPublished` is true and student holds an active enrollment
 */
export async function canLearnerAccessCourse(
  actor: CourseActor,
  courseId: string | null | undefined,
  isPublished: boolean,
  db: DbClient = getSupabaseAdminClient(),
): Promise<boolean> {
  if (!courseId) return false;
  if (actor.role === "admin") return true;
  if (actor.role === "teacher") {
    return canStaffManageCourse(actor, courseId, db);
  }
  if (actor.role !== "student" || !isPublished) return false;

  const { data, error } = await db
    .from("enrollments")
    .select("id")
    .eq("user_id", actor.id)
    .eq("course_id", courseId)
    .eq("status", "active")
    .maybeSingle();

  if (error) return false;
  return Boolean(data);
}

/**
 * True when staff may view a student's results in `courseId`:
 * - admin: across all courses and students
 * - teacher: only when assigned to `courseId` AND the student belongs to a group owned by that teacher in `courseId`
 */
export async function canTeacherViewStudentInCourse(
  actor: CourseActor,
  studentId: string,
  courseId: string | null | undefined,
  db: DbClient = getSupabaseAdminClient(),
): Promise<boolean> {
  if (!courseId) return false;
  if (actor.role === "admin") return true;
  if (actor.role !== "teacher") return false;

  const assigned = await canStaffManageCourse(actor, courseId, db);
  if (!assigned) return false;

  const { data: groups, error: groupError } = await db
    .from("classroom_groups")
    .select("id")
    .eq("teacher_id", actor.id)
    .eq("course_id", courseId);
  if (groupError || !groups?.length) return false;

  const { data: membership, error: memberError } = await db
    .from("classroom_members")
    .select("group_id")
    .eq("student_id", studentId)
    .in(
      "group_id",
      groups.map((g) => g.id),
    )
    .limit(1)
    .maybeSingle();

  if (memberError) return false;
  return Boolean(membership);
}

/**
 * Looks up whether a student already completed a specific `exerciseVersion` of an exercise,
 * returning the first and latest completed attempt IDs for review linking.
 */
export async function getCompletedExerciseVersionAttempt(
  userId: string,
  exerciseId: string,
  exerciseVersion: number,
  db: DbClient = getSupabaseAdminClient(),
): Promise<{ firstAttemptId: string; latestAttemptId: string; completedAt: string } | null> {
  const { data, error } = await db
    .from("exercise_completions")
    .select("first_attempt_id, latest_attempt_id, completed_at")
    .eq("user_id", userId)
    .eq("exercise_id", exerciseId)
    .eq("exercise_version", exerciseVersion)
    .maybeSingle();

  if (error || !data) return null;
  return {
    firstAttemptId: data.first_attempt_id,
    latestAttemptId: data.latest_attempt_id,
    completedAt: data.completed_at,
  };
}
