import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanupClassrooms } from "../cleanup-classrooms";

function fixture(nonTest = false, externalAssignment = false) {
  const rows: Record<string, Record<string, string>[]> = {
    classroom_groups: [{ id: "group", teacher_id: "teacher" }],
    classroom_members: [{ group_id: "group", student_id: nonTest ? "real" : "student" }],
    classroom_assignments: [
      { id: "assignment", group_id: "group", exercise_id: "exercise" },
      ...(externalAssignment ? [{ id: "external", group_id: "real-group", exercise_id: "exercise" }] : []),
    ],
    attempts: [{ id: "attempt", assignment_id: "assignment", user_id: "student" }],
    exercises: [{ id: "exercise", created_by: "teacher" }],
  };
  const deleted: string[] = [];
  const client = { from: vi.fn((table: string) => ({
    select: () => ({ in: (column: string, values: string[]) => ({ range: async (start: number, end: number) => ({ data: rows[table].filter((row) => values.includes(row[column])).slice(start, end + 1), error: null }) }) }),
    delete: () => ({ in: async (column: string, values: string[]) => {
      deleted.push(table);
      rows[table] = rows[table].filter((row) => !values.includes(row[column]));
      return { error: null };
    } }),
  })) } as unknown as SupabaseClient;
  return { client, deleted };
}

describe("classroom test cleanup", () => {
  it("deletes test attempts, assignments, then groups before content cleanup", async () => {
    const { client, deleted } = fixture();
    await cleanupClassrooms(client, ["teacher", "student"]);
    expect(deleted).toEqual(["attempts", "classroom_assignments", "classroom_groups"]);
  });
  it.each([[true, false], [false, true]])("refuses to delete data belonging to other users", async (nonTest, external) => {
    const { client, deleted } = fixture(nonTest, external);
    await expect(cleanupClassrooms(client, ["teacher", "student"])).rejects.toThrow("refusing");
    expect(deleted).toEqual([]);
  });
});
