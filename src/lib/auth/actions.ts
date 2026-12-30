"use server";

import { redirect } from "next/navigation";

import {
  firstIssueMessage,
  loginSchema,
  signupSchema,
  type AuthActionState,
} from "@/lib/auth/schemas";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { sanitizeReturnTo } from "@/lib/auth/workspace-home";

const UNKNOWN_CREDENTIALS = "Invalid email or password.";

// Emit while blocked so an invocation timeout still leaves a diagnostic.
async function timeSignInStep<T>(step: "password" | "profile", run: () => PromiseLike<T>): Promise<T> {
  const started = performance.now();
  const timer = setTimeout(() => {
    console.warn("slow_sign_in", { step, elapsedMs: Math.round(performance.now() - started) });
  }, 3000);
  try {
    return await run();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Signs in with an existing account.
 *
 * The same message is returned for an unknown email and a wrong password on purpose:
 * a distinct "no such user" response tells an attacker which addresses are registered.
 */
export async function signIn(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error), notice: null };
  }

  const supabase = await getSupabaseServerClient();
  const { data, error } = await timeSignInStep("password", () => supabase.auth.signInWithPassword(parsed.data));

  if (error || !data.user) {
    return { error: UNKNOWN_CREDENTIALS, notice: null };
  }

  const { data: profile } = await timeSignInStep("profile", () =>
    supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle(),
  );

  const rawNext = formData.get("next");
  const destination = sanitizeReturnTo(typeof rawNext === "string" ? rawNext : null, profile?.role ?? "student");

  // Outside any try/catch: redirect signals by throwing, and swallowing it here
  // would leave the caller on a half-rendered page.
  redirect(destination);
}

/**
 * Creates an account.
 *
 * `display_name` is written after sign-up through the user's own session, which RLS
 * permits only for their own row. That means it is only saved when Supabase returns a
 * session immediately. With email confirmation enabled there is no session yet, so the
 * name is not persisted and the user sees a notice instead.
 */
export async function signUp(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = signupSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    displayName: formData.get("displayName"),
  });

  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error), notice: null };
  }

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return { error: error.message, notice: null };
  }

  if (!data.session || !data.user) {
    return {
      error: null,
      notice:
        "Check your email to confirm the account, then sign in. Your display name is saved after confirmation.",
    };
  }

  const { error: profileError } = await supabase
    .from("profiles")
    .update({ display_name: parsed.data.displayName })
    .eq("id", data.user.id);

  if (profileError) {
    return {
      error: "Account created, but the display name could not be saved. Update it after signing in.",
      notice: null,
    };
  }

  redirect("/dashboard");
}

export async function signOut(): Promise<void> {
  const supabase = await getSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
