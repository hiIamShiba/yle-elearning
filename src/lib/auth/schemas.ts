import { z } from "zod";

/**
 * FormData values arrive as strings and must be validated at the server boundary
 * before they reach Supabase. See AGENTS.md section 4.
 */

const email = z
  .string()
  .trim()
  .min(1, "Email is required")
  .email("Enter a valid email address");

const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  // Supabase hashes with bcrypt, which ignores bytes past 72. Rejecting longer input
  // is clearer than silently ignoring the tail.
  .max(72, "Password must be 72 characters or fewer");

const displayName = z
  .string()
  .trim()
  .min(1, "Display name is required")
  .max(60, "Display name must be 60 characters or fewer");

export const loginSchema = z.object({ email, password });

export const signupSchema = z.object({ email, password, displayName });

export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.infer<typeof signupSchema>;

/** Result shape shared by the auth Server Actions and their forms. */
export type AuthActionState = {
  error: string | null;
  notice: string | null;
};

export const initialAuthState: AuthActionState = { error: null, notice: null };

/** Flattens a Zod failure into a single message suitable for display. */
export function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the form and try again.";
}
