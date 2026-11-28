import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

const run = process.env.RUN_INTEGRATION === "1";
const password = "integration-password-1";
let anon: SupabaseClient<Database>;
let student: SupabaseClient<Database>;
let admin: SupabaseClient<Database>;
let userId = "";

beforeAll(async () => {
  if (!run) return;
  const client = () => createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  anon = client();
  student = client();
  admin = getSupabaseAdminClient();
  const email = `rpc-permission-${randomUUID()}@example.com`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error("Missing user");
  userId = created.data.user.id;
  const signedIn = await student.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
});

afterAll(async () => {
  if (!userId) return;
  const result = await admin.auth.admin.deleteUser(userId);
  if (result.error) throw result.error;
});

describe.skipIf(!run)("dictation submission RPC permissions", () => {
  it.each(["anonymous", "authenticated"] as const)(
    "denies %s access to save and receipt RPCs",
    async (role) => {
      const db = role === "anonymous" ? anon : student;
      const identity = {
        p_submission_id: randomUUID(),
        p_user_id: userId,
        p_exercise_id: randomUUID(),
        p_assignment_id: null as unknown as string,
        p_request: [],
      };
      const receipt = await db.rpc("get_dictation_submission", identity);
      const save = await db.rpc("save_dictation_submission", {
        ...identity,
        p_result: { score: 1 },
        p_answers: [],
        p_expected: [],
      });
      expect(receipt.error).not.toBeNull();
      expect(save.error).not.toBeNull();
    },
  );
});
