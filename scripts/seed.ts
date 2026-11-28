/**
 * Seeds reference data and dev-only test accounts.
 *
 *   pnpm seed
 *
 * Idempotent: safe to re-run. Reference data is upserted on its natural key; test
 * accounts are created only when absent.
 *
 * An existing account is left completely alone -- including its password. Changing
 * SEED_TEST_PASSWORD therefore does NOT re-key accounts created by an earlier run, so
 * they keep whatever password they were made with. If a seeded account stops working,
 * that is the first thing to check; reset it with the admin API rather than assuming the
 * env var is authoritative.
 *
 * Credentials come from the environment, never from this file. A committed password
 * would be a real secret even for a dev project.
 *
 * This script builds its own Supabase client rather than importing from `src/`:
 * Node does not resolve the `@/*` alias, and pulling in a loader would mean a new
 * dependency for one operator tool. The cost is a few lines of env validation here.
 */

import { createClient } from "@supabase/supabase-js";

type Role = "student" | "teacher" | "admin";

const SKILLS = [
  { code: "LISTENING", name: "Listening" },
  { code: "READING", name: "Reading" },
  { code: "WRITING", name: "Writing" },
  { code: "SPEAKING", name: "Speaking" },
  { code: "VOCABULARY", name: "Vocabulary" },
  { code: "GRAMMAR", name: "Grammar" },
];

const COURSE = {
  slug: "b1-preliminary",
  name: "B1 Preliminary",
  level: "B1",
  description: "Cambridge B1 Preliminary. Content arrives in later phases.",
  // Stays unpublished until there is content worth showing.
  isPublished: false,
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env.local and fill in the value.`,
    );
  }
  return value;
}

async function main() {
  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log("Seeding skills...");
  const { data: skills, error: skillError } = await supabase
    .from("skills")
    .upsert(SKILLS, { onConflict: "code" })
    .select("id, code");
  if (skillError) throw skillError;
  console.log(`  ${skills?.length ?? 0} skills`);

  console.log("Seeding course...");
  const { data: course, error: courseError } = await supabase
    .from("courses")
    .upsert(
      {
        slug: COURSE.slug,
        name: COURSE.name,
        level: COURSE.level,
        description: COURSE.description,
        is_published: COURSE.isPublished,
      },
      { onConflict: "slug" },
    )
    .select("id, slug, is_published")
    .single();
  if (courseError) throw courseError;
  console.log(`  ${course.slug} (published=${course.is_published})`);

  console.log("Linking course skills...");
  const links = (skills ?? []).map((skill) => ({
    course_id: course.id,
    skill_id: skill.id,
  }));
  const { error: linkError } = await supabase
    .from("course_skills")
    .upsert(links, { onConflict: "course_id,skill_id" });
  if (linkError) throw linkError;
  console.log(`  ${links.length} links`);

  // Roles are never assignable through the UI (specs/auth-and-data-model.md 1.1), so
  // staff accounts are created here with the role already set, then promoted by an
  // operator UPDATE if they ever need to change.
  const staff = [
    { env: "SEED_TEACHER_EMAIL", role: "teacher" as Role, label: "teacher" },
    { env: "SEED_ADMIN_EMAIL", role: "admin" as Role, label: "admin" },
  ].filter((entry) => process.env[entry.env]);

  if (staff.length === 0) {
    console.log("No SEED_TEACHER_EMAIL / SEED_ADMIN_EMAIL set; skipping test accounts.");
    return;
  }

  const password = required("SEED_TEST_PASSWORD");

  console.log("Creating test accounts...");
  const seededTeacherEmails: string[] = [];
  for (const entry of staff) {
    const email = required(entry.env);
    if (entry.role === "teacher") {
      seededTeacherEmails.push(email.toLowerCase());
    }

    const { data: created, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      // user_metadata is not the role source of truth; the signup trigger writes
      // 'student', so the promotion below is what actually grants the role.
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) {
        console.log(`  ${entry.label}: already exists, leaving as is`);
        continue;
      }
      throw error;
    }

    // Role changes are an operator action by design, so this is deliberately explicit.
    const { error: promoteError } = await supabase
      .from("profiles")
      .update({ role: entry.role })
      .eq("id", created.user.id);

    if (promoteError) {
      console.warn(`  ${entry.label}: created but role promotion failed: ${promoteError.message}`);
      continue;
    }

    console.log(`  ${entry.label}: ${email} -> ${entry.role}`);
  }

  if (seededTeacherEmails.length > 0) {
    const { data: userPage, error: listError } = await supabase.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (listError) throw listError;
    for (const teacherEmail of seededTeacherEmails) {
      const authUser = userPage.users.find((u) => u.email?.toLowerCase() === teacherEmail);
      if (!authUser) continue;
      const { error: assignError } = await supabase
        .from("teacher_courses")
        .upsert(
          { teacher_id: authUser.id, course_id: course.id },
          { onConflict: "teacher_id,course_id" },
        );
      if (assignError) throw assignError;
      console.log(`  assigned teacher ${teacherEmail} to ${course.slug}`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
