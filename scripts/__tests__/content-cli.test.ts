import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { parseContentArguments, runContentCommand } from "../content-cli";

const actorId = "d54f9430-0838-4355-a01b-2dc914647780";
const input = {
  courseSlug: "b1-preliminary", skillCode: "LISTENING", exerciseType: "dictation", slug: "new-dictation", title: "New dictation", instructions: "Listen and write.",
  source: {provider: "original", sourceUrl: null, permissionStatus: "owned"},
  audio: {objectKey: "courses/b1-preliminary/LISTENING/new-dictation/audio/recording.mp3"},
  items: [{position: 1, startMs: 0, endMs: 1500, transcript: "A short sentence.", scoring: {mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true}}],
};

function fixture(options: {role?: string; owner?: string; duration?: number; duplicate?: boolean; pending?: boolean; unassignedCourse?: boolean} = {}) {
  const writes: {table: string; rows: unknown}[] = [];
  const rows: Record<string, unknown> = {
    profiles: {id: actorId, role: options.role ?? "teacher"}, courses: {id: "course"}, skills: {id: "skill"}, course_skills: {course_id: "course"},
    teacher_courses: options.unassignedCourse ? [] : [{course_id: "course", teacher_id: actorId}],
    media_assets: {id: "asset", upload_state: options.pending ? "pending" : "ready", duration_ms: options.duration ?? 2000, created_by: options.owner ?? actorId},
  };
  const db = {from(table: string) {
    let writing = false;
    const result = () => writing && table === "exercises" ? options.duplicate ? {data: null, error: {code: "23505"}} : {data: {id: "new-exercise"}, error: null} : {data: rows[table] ?? null, error: null};
    const query = {
      select() { return query; }, eq() { return query; },
      insert(values: unknown) { writing = true; writes.push({table, rows: values}); return query; },
      async maybeSingle() { return result(); }, async single() { return result(); },
      then(resolve: (value: ReturnType<typeof result>) => unknown) { return Promise.resolve(result()).then(resolve); },
    };
    return query;
  }} as unknown as SupabaseClient<Database>;
  return {db, writes};
}

describe("operator content commands", () => {
  it("requires explicit attribution before any import and rejects ambiguous arguments", () => {
    expect(() => parseContentArguments(["import", "lesson.json"])).toThrow(/actor/);
    expect(() => parseContentArguments(["import", "lesson.json", "--actor", "not-a-uuid"])).toThrow();
    expect(() => parseContentArguments(["validate", "lesson.json", "--publish"])).toThrow(/Usage/);
    expect(parseContentArguments(["validate", "lesson.json"])).toEqual({mode: "validate", file: "lesson.json", actorId: undefined});
  });
  it("validates registered references without writing anything", async () => {
    const {db, writes} = fixture();
    expect(await runContentCommand(db, parseContentArguments(["validate", "lesson.json"]), input)).toMatch(/No changes made/);
    expect(writes).toEqual([]);
  });
  it("refuses a student actor before writing", async () => {
    const {db, writes} = fixture({role: "student"});
    await expect(runContentCommand(db, parseContentArguments(["import", "lesson.json", "--actor", actorId]), input)).rejects.toThrow(/teacher or administrator/);
    expect(writes).toEqual([]);
  });
  it("does not let a teacher import another creator's recording", async () => {
    const {db, writes} = fixture({owner: "another-profile"});
    await expect(runContentCommand(db, parseContentArguments(["import", "lesson.json", "--actor", actorId]), input)).rejects.toThrow(/recording/);
    expect(writes).toEqual([]);
  });
  it("rejects invalid timing and unfinished recordings before writing", async () => {
    for (const options of [{duration: 1000}, {pending: true}]) {
      const {db, writes} = fixture(options);
      await expect(runContentCommand(db, parseContentArguments(["import", "lesson.json", "--actor", actorId]), input)).rejects.toThrow();
      expect(writes).toEqual([]);
    }
  });
  it("creates only an unpublished draft and preserves configured scoring and ownership", async () => {
    const {db, writes} = fixture();
    expect(await runContentCommand(db, parseContentArguments(["import", "lesson.json", "--actor", actorId]), input)).toMatch(/unpublished draft new-exercise/);
    expect(writes[0]).toMatchObject({table: "exercises", rows: {created_by: actorId, is_published: false, permission_status: "owned"}});
    expect(writes.map(write => write.table)).toEqual(["exercises", "media_segments", "exercise_items", "answer_keys"]);
    expect(writes.at(-1)?.rows).toMatchObject([{answer: {transcript: input.items[0].transcript}, scoring_config: input.items[0].scoring}]);
  });
  it("stops on the unique constraint without creating segments or overwriting existing content", async () => {
    const {db, writes} = fixture({duplicate: true});
    await expect(runContentCommand(db, parseContentArguments(["import", "lesson.json", "--actor", actorId]), input)).rejects.toThrow(/already exists/);
    expect(writes.map(write => write.table)).toEqual(["exercises"]);
  });
  it("parses publish arguments and requires an actor and exercise uuid", () => {
    const exerciseId = "11111111-1111-4111-8111-111111111111";
    expect(() => parseContentArguments(["publish", exerciseId])).toThrow(/actor/);
    expect(() => parseContentArguments(["publish", "not-a-uuid", "--actor", actorId])).toThrow();
    expect(parseContentArguments(["publish", exerciseId, "--actor", actorId])).toEqual({
      mode: "publish",
      exerciseId,
      actorId,
    });
  });
});
