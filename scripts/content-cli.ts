import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
// Native Node needs explicit extensions; the operator-only --import hook handles src aliases.
// @ts-expect-error TS5097: required for the native Node entry point
import { getPublicEnv, getServerEnv } from "../src/lib/env.ts";
// @ts-expect-error TS5097: required for the native Node entry point
import { importDictation, validateDictationImport } from "../src/features/content/import-dictation.ts";
import type { Database } from "../src/lib/supabase/database.types";

export function parseContentArguments(args: string[]) {
  const [mode, file, ...rest] = args;
  if ((mode !== "validate" && mode !== "import") || !file || file.startsWith("--") || (rest.length !== 0 && (rest.length !== 2 || rest[0] !== "--actor"))) {
    throw new Error("Usage: pnpm content:validate <file.json> [--actor <profile-uuid>] or pnpm content:import <file.json> --actor <profile-uuid>");
  }
  const actorId = rest.length ? z.uuid().parse(rest[1]) : undefined;
  if (mode === "import" && !actorId) throw new Error("Import requires --actor <teacher-or-admin-profile-uuid> for ownership and attribution.");
  return {mode, file, actorId};
}

export async function runContentCommand(db: SupabaseClient<Database>, options: ReturnType<typeof parseContentArguments>, raw: unknown) {
  let actor: { id: string; role: string } | undefined;
  if (options.actorId) {
    const profile = await db.from("profiles").select("id, role").eq("id", options.actorId).maybeSingle();
    if (profile.error || !profile.data || !["teacher", "admin"].includes(profile.data.role)) throw new Error("The actor must be an existing teacher or administrator profile.");
    actor = profile.data;
  }
  if (options.mode === "validate") {
    const result = await validateDictationImport(db, raw, actor);
    return `Valid dictation: ${result.input.items.length} items. Course, skill assignment, recording, and segment bounds verified. No changes made.`;
  }
  if (!actor) throw new Error("Import requires a verified actor.");
  const exerciseId = await importDictation(db, raw, actor);
  return `Created unpublished draft ${exerciseId}. Review it in /teacher/exercises/${exerciseId} before publishing.`;
}

async function main() {
  const options = parseContentArguments(process.argv.slice(2));
  const raw: unknown = JSON.parse((await readFile(options.file, "utf8")).replace(/^\uFEFF/, ""));
  const pub = getPublicEnv(), env = getServerEnv();
  const db = createClient<Database>(pub.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {auth: {persistSession: false, autoRefreshToken: false}});
  console.log(await runContentCommand(db, options, raw));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error: unknown) => {
  console.error(error instanceof z.ZodError ? error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("\n") : error instanceof Error ? error.message : "Content command failed.");
  process.exitCode = 1;
});
