import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getPublicEnv } from "@/lib/env";

/**
 * Refreshes the Supabase auth session on matched requests.
 *
 * Proxy is an optimistic layer only. Calling `auth.getUser()` is what makes
 * `@supabase/ssr` renew the auth cookies, so Server Components see a current
 * session on the same request. Authorization is enforced in Server Components,
 * Server Actions, and RLS — never here. See AGENTS.md section 3.
 */
export async function proxy(request: NextRequest) {
  const env = getPublicEnv();

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Update the request first so downstream handlers read the new tokens.
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          // Rebuild the response around the mutated request.
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Do not remove this call. Without it the client above is constructed but the
  // session is never refreshed, and auth silently stops surviving a refresh.
  await supabase.auth.getUser();

  return supabaseResponse;
}

export const config = {
  matcher: [
    // Skip static assets and image optimization: Proxy runs on every matched
    // request, and each one costs an auth round-trip to Supabase.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
