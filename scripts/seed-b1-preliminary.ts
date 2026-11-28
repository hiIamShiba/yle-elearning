/**
 * Idempotent operator CLI to validate, import, and optionally publish all 34 B1 Preliminary
 * structured exercise JSON files across Vocabulary, Grammar, Reading, and Listening.
 *
 * Run via:
 *   node --import ./scripts/content-loader.mjs --env-file-if-exists=.env.local scripts/seed-b1-preliminary.ts [--dry-run] [--actor <teacher-or-admin-uuid>] [--publish] [--skip-listening]
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
// @ts-expect-error TS5097: required for the native Node entry point
import { importExerciseDraft, validateExerciseImport } from "../src/features/content/import-exercise.ts";
// @ts-expect-error TS5097: required for the native Node entry point
import { publishExercise } from "../src/features/content/publish-exercise.ts";
// @ts-expect-error TS5097: required for the native Node entry point
import { structuredExerciseImportSchema } from "../src/features/exercises/contracts/schemas.ts";
// @ts-expect-error TS5097: required for the native Node entry point
import { getPublicEnv, getServerEnv } from "../src/lib/env.ts";
import type { Database } from "../src/lib/supabase/database.types";

export const B1_COURSE_DEF = {
  slug: "b1-preliminary",
  name: "B1 Preliminary",
  level: "B1",
  description: "Cambridge B1 Preliminary across Vocabulary, Grammar, Reading, and Listening.",
} as const;

export const B1_SKILLS = [
  { code: "VOCABULARY", name: "Vocabulary" },
  { code: "GRAMMAR", name: "Grammar" },
  { code: "READING", name: "Reading" },
  { code: "LISTENING", name: "Listening" },
] as const;

const SKILL_FOLDERS = ["vocabulary", "grammar", "reading", "listening"] as const;

export type SeedB1Options = {
  dryRun: boolean;
  actorId?: string;
  publish: boolean;
  skipListening: boolean;
};

export function parseSeedB1Arguments(args: string[]): SeedB1Options {
  let dryRun = false;
  let publish = false;
  let skipListening = false;
  let actorId: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--publish") {
      publish = true;
    } else if (arg === "--skip-listening") {
      skipListening = true;
    } else if (arg === "--actor") {
      const next = args[++i];
      if (!next) throw new Error("--actor requires a teacher or admin profile UUID.");
      actorId = z.uuid().parse(next);
    } else {
      throw new Error(
        "Usage: seed-b1-preliminary.ts [--dry-run] [--actor <teacher-or-admin-uuid>] [--publish] [--skip-listening]",
      );
    }
  }

  if (!dryRun && !actorId) {
    throw new Error("--actor <teacher-or-admin-uuid> is required unless --dry-run is set.");
  }

  return { dryRun, actorId, publish, skipListening };
}

export function discoverB1ContentFiles(rootDir = process.cwd(), includeListening = true): string[] {
  const baseDir = join(rootDir, "content", "b1-preliminary");
  const files: string[] = [];

  for (const folder of SKILL_FOLDERS) {
    if (!includeListening && folder === "listening") continue;
    const dir = join(baseDir, folder);
    const entries = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => relative(rootDir, join(dir, name)).replace(/\\/g, "/"));
    files.push(...entries);
  }

  return files;
}

export async function ensureB1CourseAndSkills(
  db: SupabaseClient<Database>,
  publishCourse: boolean,
): Promise<{ courseId: string }> {
  const skillsRes = await db
    .from("skills")
    .upsert(
      B1_SKILLS.map((s) => ({ code: s.code, name: s.name })),
      { onConflict: "code" },
    )
    .select("id, code");
  if (skillsRes.error) throw skillsRes.error;

  const existingCourse = await db
    .from("courses")
    .select("id, is_published")
    .eq("slug", B1_COURSE_DEF.slug)
    .maybeSingle();
  if (existingCourse.error) throw existingCourse.error;

  let courseId: string;
  if (existingCourse.data) {
    courseId = existingCourse.data.id;
    if (publishCourse && !existingCourse.data.is_published) {
      const upd = await db
        .from("courses")
        .update({ is_published: true, description: B1_COURSE_DEF.description })
        .eq("id", courseId);
      if (upd.error) throw upd.error;
    }
  } else {
    const ins = await db
      .from("courses")
      .insert({
        slug: B1_COURSE_DEF.slug,
        name: B1_COURSE_DEF.name,
        level: B1_COURSE_DEF.level,
        description: B1_COURSE_DEF.description,
        is_published: publishCourse,
      })
      .select("id")
      .single();
    if (ins.error) throw ins.error;
    courseId = ins.data.id;
  }

  const links = (skillsRes.data ?? []).map((skill) => ({
    course_id: courseId,
    skill_id: skill.id,
  }));
  const linkRes = await db.from("course_skills").upsert(links, { onConflict: "course_id,skill_id" });
  if (linkRes.error) throw linkRes.error;

  return { courseId };
}

async function main() {
  const options = parseSeedB1Arguments(process.argv.slice(2));
  const files = discoverB1ContentFiles(process.cwd(), !options.skipListening);

  if (options.dryRun) {
    let totalItems = 0;
    for (const relPath of files) {
      const raw = JSON.parse(readFileSync(resolve(process.cwd(), relPath), "utf8").replace(/^\uFEFF/, ""));
      const parsed = structuredExerciseImportSchema.parse(raw);
      totalItems += parsed.items.length;
    }
    console.log(
      `Dry run validated ${files.length} B1 Preliminary content files (${totalItems} total items).`,
    );
    return;
  }

  const pub = getPublicEnv();
  const env = getServerEnv();
  const db = createClient<Database>(pub.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const actorRes = await db
    .from("profiles")
    .select("id, role")
    .eq("id", options.actorId!)
    .maybeSingle();
  if (actorRes.error || !actorRes.data || !["teacher", "admin"].includes(actorRes.data.role)) {
    throw new Error("The actor must be an existing teacher or administrator profile.");
  }
  const actor = actorRes.data;

  const { courseId } = await ensureB1CourseAndSkills(db, options.publish);
  if (actor.role === "teacher") {
    const assignRes = await db
      .from("teacher_courses")
      .upsert({ teacher_id: actor.id, course_id: courseId }, { onConflict: "teacher_id,course_id" });
    if (assignRes.error) throw assignRes.error;
  }

  let importedCount = 0;
  let publishedCount = 0;

  for (const relPath of files) {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), relPath), "utf8").replace(/^\uFEFF/, ""));
    await validateExerciseImport(db, raw, actor);
    const imported = await importExerciseDraft(db, raw, actor);
    importedCount += 1;

    if (options.publish) {
      await publishExercise(db, imported.exerciseId, actor);
      publishedCount += 1;
    }
  }

  console.log(
    `B1 Preliminary rollout complete: imported=${importedCount}, published=${publishedCount}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof z.ZodError ? error.issues[0]?.message ?? "Validation failed." : String(error));
    process.exitCode = 1;
  });
}
