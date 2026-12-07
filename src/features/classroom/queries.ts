import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";
import { CLASSROOM_SUPPORTED_EXERCISE_TYPES } from "@/features/exercises/registry";
import { getAuthorizedCourseIds } from "@/lib/auth/course-access";
import { requireAuth } from "@/lib/auth/require-auth";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

function assertId(id: string) {
  if (!z.uuid().safeParse(id).success) notFound();
}
function check(error: unknown) {
  if (error) throw new Error("Classroom data could not be loaded. Please try again.");
}

export async function studentAssignments() {
  const user = await requireAuth();
  const db = await getSupabaseServerClient();
  const memberships = await db.from("classroom_members").select("group_id").eq("student_id", user.id);
  check(memberships.error);
  const ids = (memberships.data ?? []).map((row) => row.group_id);
  if (!ids.length) return [];

  const [assignments, groups] = await Promise.all([
    db
      .from("classroom_assignments")
      .select("id, group_id, exercise_id, created_at")
      .in("group_id", ids)
      .order("created_at", { ascending: false }),
    db.from("classroom_groups").select("id, name, course_id").in("id", ids),
  ]);
  check(assignments.error);
  check(groups.error);

  const visibleGroupIds = new Set((groups.data ?? []).map((g) => g.id));
  const filteredAssignments = (assignments.data ?? []).filter((a) => visibleGroupIds.has(a.group_id));
  const exerciseIds = [...new Set(filteredAssignments.map((row) => row.exercise_id))];
  const exercises = exerciseIds.length
    ? await db
        .from("exercises")
        .select("id, title, exercise_type, course_id")
        .eq("is_published", true)
        .in("id", exerciseIds)
    : { data: [], error: null };
  check(exercises.error);

  const groupMap = new Map((groups.data ?? []).map((g) => [g.id, g]));
  const exerciseMap = new Map((exercises.data ?? []).map((e) => [e.id, e]));

  return filteredAssignments.map((assignment) => {
    const exercise = exerciseMap.get(assignment.exercise_id);
    const group = groupMap.get(assignment.group_id);
    return {
      ...assignment,
      title: exercise?.title,
      exercise_type: exercise?.exercise_type ?? null,
      course_id: group?.course_id ?? exercise?.course_id ?? null,
      group_name: group?.name ?? null,
    };
  });
}

export async function studentAssignment(id: string) {
  const user = await requireAuth();
  assertId(id);
  const db = await getSupabaseServerClient();
  const assignment = await db
    .from("classroom_assignments")
    .select("id, group_id, exercise_id")
    .eq("id", id)
    .maybeSingle();
  if (assignment.error || !assignment.data) notFound();
  const [member, group] = await Promise.all([
    db
      .from("classroom_members")
      .select("group_id")
      .eq("group_id", assignment.data.group_id)
      .eq("student_id", user.id)
      .maybeSingle(),
    db
      .from("classroom_groups")
      .select("id, course_id")
      .eq("id", assignment.data.group_id)
      .maybeSingle(),
  ]);
  if (member.error || !member.data || group.error || !group.data) notFound();
  return assignment.data;
}

export async function teacherGroups() {
  const profile = await requireRole("teacher", "admin");
  const db = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();
  const assignedCourseIds = await getAuthorizedCourseIds(profile, admin);

  const groupsQuery =
    profile.role === "admin"
      ? db.from("classroom_groups").select("id, name, course_id, teacher_id, created_at").order("created_at", { ascending: false })
      : db
          .from("classroom_groups")
          .select("id, name, course_id, teacher_id, created_at")
          .eq("teacher_id", profile.id)
          .order("created_at", { ascending: false });

  const coursesQuery =
    profile.role === "admin"
      ? admin.from("courses").select("id, name").order("name")
      : assignedCourseIds.length
        ? admin.from("courses").select("id, name").in("id", assignedCourseIds).order("name")
        : Promise.resolve({ data: [], error: null });

  const [groupsRes, coursesRes] = await Promise.all([groupsQuery, coursesQuery]);
  check(groupsRes.error);
  check(coursesRes.error);

  const courseNameMap = new Map((coursesRes.data ?? []).map((c) => [c.id, c.name]));

  return {
    profile,
    courses: coursesRes.data ?? [],
    groups: (groupsRes.data ?? []).map((g) => ({
      ...g,
      courseName: g.course_id ? (courseNameMap.get(g.course_id) ?? "Course") : "Unassigned course",
    })),
  };
}

export async function teacherGroup(id: string) {
  const profile = await requireRole("teacher", "admin");
  assertId(id);
  const db = await getSupabaseServerClient();
  const groupQuery =
    profile.role === "admin"
      ? db.from("classroom_groups").select("id, name, course_id, teacher_id").eq("id", id).maybeSingle()
      : db
          .from("classroom_groups")
          .select("id, name, course_id, teacher_id")
          .eq("id", id)
          .eq("teacher_id", profile.id)
          .maybeSingle();

  const group = await groupQuery;
  if (group.error || !group.data || !group.data.course_id) notFound();

  const [roster, assignments, exercises, course] = await Promise.all([
    db.rpc("classroom_group_roster", { p_group_id: id }),
    db
      .from("classroom_assignments")
      .select("id, exercise_id, created_at")
      .eq("group_id", id)
      .order("created_at", { ascending: false }),
    db
      .from("exercises")
      .select("id, title, exercise_type, content_revision")
      .eq("course_id", group.data.course_id)
      .in("exercise_type", [...CLASSROOM_SUPPORTED_EXERCISE_TYPES])
      .eq("is_published", true)
      .in("permission_status", ["owned", "licensed", "permission-granted"])
      .order("title"),
    db.from("courses").select("id, name").eq("id", group.data.course_id).maybeSingle(),
  ]);
  check(roster.error);
  check(assignments.error);
  check(exercises.error);
  check(course.error);
  const dictations = (exercises.data ?? []).filter(row => row.exercise_type === "dictation");
  const study = dictations.length ? await getSupabaseAdminClient().from("dictation_study_revisions")
    .select("exercise_id, content_revision").in("exercise_id", dictations.map(row => row.id)) : null;
  check(study?.error);
  const previouslyPublished = new Set(study?.data?.map(row => `${row.exercise_id}:${row.content_revision}`));

  return {
    group: group.data,
    courseName: course.data?.name ?? "Course",
    roster: roster.data ?? [],
    assignments: assignments.data ?? [],
    exercises: (exercises.data ?? []).map(row => ({
      ...row, studyTranscriptPublished: previouslyPublished.has(`${row.id}:${row.content_revision}`),
    })),
  };
}

export async function teacherAssignment(id: string) {
  const profile = await requireRole("teacher", "admin");
  assertId(id);
  const db = await getSupabaseServerClient();
  const assignment = await db
    .from("classroom_assignments")
    .select("id, group_id, exercise_id")
    .eq("id", id)
    .maybeSingle();
  if (assignment.error || !assignment.data) notFound();

  const groupQuery =
    profile.role === "admin"
      ? db.from("classroom_groups").select("id, name, course_id").eq("id", assignment.data.group_id).maybeSingle()
      : db
          .from("classroom_groups")
          .select("id, name, course_id")
          .eq("id", assignment.data.group_id)
          .eq("teacher_id", profile.id)
          .maybeSingle();

  const group = await groupQuery;
  if (group.error || !group.data) notFound();

  const [roster, exercise] = await Promise.all([
    db.rpc("classroom_roster", { p_assignment_id: id }),
    db.from("exercises").select("title, exercise_type").eq("id", assignment.data.exercise_id).maybeSingle(),
  ]);
  check(roster.error);
  check(exercise.error);

  return {
    assignment: assignment.data,
    group: group.data,
    title: exercise.data?.title ?? "Unavailable exercise",
    exerciseType: exercise.data?.exercise_type ?? "dictation",
    roster: roster.data ?? [],
  };
}

export async function staffResults(filters: {
  courseId?: string;
  groupId?: string;
  source?: string;
}) {
  const profile = await requireRole("teacher", "admin");
  const db = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();

  const courseId = filters.courseId && z.uuid().safeParse(filters.courseId).success ? filters.courseId : null;
  const groupId = filters.groupId && z.uuid().safeParse(filters.groupId).success ? filters.groupId : null;

  const assignedCourseIds = await getAuthorizedCourseIds(profile, admin);
  const [coursesRes, groupsRes, resultsRes] = await Promise.all([
    profile.role === "admin"
      ? admin.from("courses").select("id, name").order("name")
      : assignedCourseIds.length
        ? admin.from("courses").select("id, name").in("id", assignedCourseIds).order("name")
        : Promise.resolve({ data: [], error: null }),
    profile.role === "admin"
      ? db.from("classroom_groups").select("id, name, course_id").order("name")
      : db.from("classroom_groups").select("id, name, course_id").eq("teacher_id", profile.id).order("name"),
    db.rpc("classroom_course_results", {
      p_course_id: courseId ?? (null as unknown as string),
      p_group_id: groupId ?? (null as unknown as string),
    }),
  ]);

  check(coursesRes.error);
  check(groupsRes.error);
  check(resultsRes.error);

  const rows = (resultsRes.data ?? []).filter((row) => {
    if (!filters.source || filters.source === "all") return true;
    return row.source_kind === filters.source;
  });

  return {
    profile,
    courses: coursesRes.data ?? [],
    groups: groupsRes.data ?? [],
    results: rows,
  };
}

export type StaffAttemptDetailPayload = {
  attempt: {
    id: string;
    exercise_id: string;
    course_id: string | null;
    assignment_id: string | null;
    started_at: string;
    submitted_at: string | null;
    score: number | null;
    max_score: number | null;
    is_completed: boolean;
    review_unlocked: boolean;
    finalization_reason: string | null;
    source_kind: "assignment" | "independent";
  };
  exercise: {
    id: string;
    title: string;
    exercise_type: string;
    course_id: string | null;
    course_name: string | null;
  };
  student: {
    id: string;
    display_name: string;
    email: string | null;
  };
  answers: Array<{
    id: string;
    exercise_item_id: string;
    position: number;
    prompt: string | null;
    item_kind: string;
    response: unknown;
    is_correct: boolean | null;
    score: number | null;
    answered_at: string;
    feedback: unknown;
  }>;
};

export async function staffAttemptDetail(attemptId: string): Promise<StaffAttemptDetailPayload> {
  await requireRole("teacher", "admin");
  assertId(attemptId);
  const db = await getSupabaseServerClient();
  const { data, error } = await db.rpc("classroom_student_attempt_detail", {
    p_attempt_id: attemptId,
  });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    notFound();
  }
  return data as unknown as StaffAttemptDetailPayload;
}
