import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";
import { CLASSROOM_SUPPORTED_EXERCISE_TYPES } from "@/features/exercises/registry";
import { requireAuth } from "@/lib/auth/require-auth";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseServerClient } from "@/lib/supabase/server";

function assertId(id: string) { if (!z.uuid().safeParse(id).success) notFound(); }
function check(error: unknown) { if (error) throw new Error("Classroom data could not be loaded. Please try again."); }

export async function studentAssignments() {
  const user = await requireAuth();
  const db = await getSupabaseServerClient();
  const memberships = await db.from("classroom_members").select("group_id").eq("student_id", user.id);
  check(memberships.error);
  const ids = (memberships.data ?? []).map(row => row.group_id);
  if (!ids.length) return [];
  const assignments = await db.from("classroom_assignments").select("id, group_id, exercise_id, created_at").in("group_id", ids).order("created_at", { ascending: false });
  check(assignments.error);
  const exerciseIds = [...new Set((assignments.data ?? []).map(row => row.exercise_id))];
  const exercises = exerciseIds.length ? await db.from("exercises").select("id, title").eq("is_published", true).in("id", exerciseIds) : {data: [], error: null};
  check(exercises.error);
  return (assignments.data ?? []).map(assignment => ({...assignment, title: exercises.data?.find(exercise => exercise.id === assignment.exercise_id)?.title}));
}

export async function studentAssignment(id: string) {
  const user = await requireAuth();
  assertId(id);
  const db = await getSupabaseServerClient();
  const assignment = await db.from("classroom_assignments").select("id, group_id, exercise_id").eq("id", id).maybeSingle();
  if (assignment.error || !assignment.data) notFound();
  const member = await db.from("classroom_members").select("group_id").eq("group_id", assignment.data.group_id).eq("student_id", user.id).maybeSingle();
  if (member.error || !member.data) notFound();
  return assignment.data;
}

export async function teacherGroups() {
  const profile = await requireRole("teacher", "admin");
  const db = await getSupabaseServerClient();
  const result = await db.from("classroom_groups").select("id, name, created_at").eq("teacher_id", profile.id).order("created_at", {ascending: false});
  check(result.error);
  return result.data ?? [];
}

export async function teacherGroup(id: string) {
  const profile = await requireRole("teacher", "admin");
  assertId(id);
  const db = await getSupabaseServerClient();
  const group = await db.from("classroom_groups").select("id, name").eq("id", id).eq("teacher_id", profile.id).maybeSingle();
  if (group.error || !group.data) notFound();
  const [roster, assignments, exercises] = await Promise.all([
    db.rpc("classroom_group_roster", {p_group_id: id}),
    db.from("classroom_assignments").select("id, exercise_id, created_at").eq("group_id", id).order("created_at", {ascending: false}),
    db.from("exercises").select("id, title").in("exercise_type", [...CLASSROOM_SUPPORTED_EXERCISE_TYPES]).eq("is_published", true).in("permission_status", ["owned", "licensed", "permission-granted"]).order("title"),
  ]);
  check(roster.error); check(assignments.error); check(exercises.error);
  return {group: group.data, roster: roster.data ?? [], assignments: assignments.data ?? [], exercises: exercises.data ?? []};
}

export async function teacherAssignment(id: string) {
  const profile = await requireRole("teacher", "admin");
  assertId(id);
  const db = await getSupabaseServerClient();
  const assignment = await db.from("classroom_assignments").select("id, group_id, exercise_id").eq("id", id).maybeSingle();
  if (assignment.error || !assignment.data) notFound();
  const group = await db.from("classroom_groups").select("id, name").eq("id", assignment.data.group_id).eq("teacher_id", profile.id).maybeSingle();
  if (group.error || !group.data) notFound();
  const [roster, exercise] = await Promise.all([
    db.rpc("classroom_roster", {p_assignment_id: id}),
    db.from("exercises").select("title").eq("id", assignment.data.exercise_id).maybeSingle(),
  ]);
  check(roster.error); check(exercise.error);
  return {assignment: assignment.data, group: group.data, title: exercise.data?.title ?? "Unavailable exercise", roster: roster.data ?? []};
}
