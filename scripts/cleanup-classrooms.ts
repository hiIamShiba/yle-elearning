import type { SupabaseClient } from "@supabase/supabase-js";

/** Remove only classrooms owned by test accounts, before their exercises are unlocked. */
export async function cleanupClassrooms(supabase: SupabaseClient, userIds: string[]): Promise<void> {
  if (!userIds.length) return;
  const testUsers = new Set(userIds);
  const read = async (table: string, columns: string, column: string, values: string[]) => {
    if (!values.length) return [];
    const rows: Record<string, string>[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase.from(table).select(columns).in(column, values).range(offset, offset + 499);
      if (error) throw error;
      const page = (data ?? []) as unknown as Record<string, string>[];
      rows.push(...page);
      if (page.length < 500) return rows;
    }
  };
  const groups = await read("classroom_groups", "id", "teacher_id", userIds);
  const groupIds = groups.map((row) => row.id);
  const assignments = await read("classroom_assignments", "id,group_id,exercise_id", "group_id", groupIds);
  const assignmentIds = assignments.map((row) => row.id);
  const members = await read("classroom_members", "student_id", "group_id", groupIds);
  const attempts = await read("attempts", "id,user_id", "assignment_id", assignmentIds);
  if (members.some((row) => !testUsers.has(row.student_id)) || attempts.some((row) => !testUsers.has(row.user_id))) {
    throw new Error("A test classroom contains a non-test learner or attempt; refusing classroom cleanup.");
  }
  // An exercise created by a disposable teacher may have been assigned to a real
  // classroom. Never remove that classroom or its attempts to make cleanup succeed.
  const ownedGroups = new Set(groupIds);
  const studentMemberships = await read("classroom_members", "group_id", "student_id", userIds);
  if (studentMemberships.some((row) => !ownedGroups.has(row.group_id))) {
    throw new Error("A test learner belongs to a non-test classroom; refusing cleanup.");
  }
  const exercises = await read("exercises", "id", "created_by", userIds);
  const references = await read("classroom_assignments", "id", "exercise_id", exercises.map((row) => row.id));
  const ownedAssignments = new Set(assignmentIds);
  if (references.some((row) => !ownedAssignments.has(row.id))) {
    throw new Error("A test exercise is assigned outside test-owned classrooms; refusing cleanup.");
  }
  const remove = async (table: string, column: string, values: string[]) => {
    if (!values.length) return;
    const { error } = await supabase.from(table).delete().in(column, values);
    if (error) throw error;
  };
  await remove("attempts", "assignment_id", assignmentIds);
  await remove("classroom_assignments", "id", assignmentIds);
  // Memberships cascade with the group; their composite key has no id column.
  await remove("classroom_groups", "id", groupIds);
}
