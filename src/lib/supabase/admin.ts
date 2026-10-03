import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { getPublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Server-only Supabase client authenticated with the service role key.
 *
 * Deliberately separate from `getServerEnv()`, which validates the service role key
 * together with the four R2 credentials. Those are two unrelated trust domains, and
 * bundling them meant seeding and admin work could not run before Phase 02 supplied
 * the R2 values. This accessor validates the key on its own.
 *
 * The service role bypasses RLS entirely, so every caller is responsible for its own
 * authorization checks. Use it for seeding, test fixtures, and server-side grading --
 * never to serve a request that trusts anything the client supplied.
 */

const adminEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
});

export type AdminEnv = z.infer<typeof adminEnvSchema>;

export function getSupabaseAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("getSupabaseAdminClient() must only be called on the server");
  }

  const parsed = adminEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });

  if (!parsed.success) {
    throw new Error(
      "Invalid environment configuration: SUPABASE_SERVICE_ROLE_KEY. Add it to .env.local.",
    );
  }

  const env = getPublicEnv();

  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, parsed.data.SUPABASE_SERVICE_ROLE_KEY, {
    // No cookies, no session: this client is stateless and never carries a user.
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
