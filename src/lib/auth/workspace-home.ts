import type { Role } from "@/types/common";

const VALID_ROLES = new Set<string>(["student", "teacher", "admin"]);

export function isKnownRole(role: string | null | undefined): role is Role {
  return typeof role === "string" && VALID_ROLES.has(role);
}

/**
 * Resolves the canonical home route for a server-verified role.
 */
export function getRoleHome(role: string | null | undefined): "/dashboard" | "/teacher" | "/admin" | "/login" {
  if (role === "admin") return "/admin";
  if (role === "teacher") return "/teacher";
  if (role === "student") return "/dashboard";
  return "/login";
}

/**
 * Validates an optional post-login `next` path against open-redirect and
 * role-inappropriate targets, returning the safe destination for `role`.
 */
export function sanitizeReturnTo(
  rawNext: string | null | undefined,
  role: string | null | undefined,
): string {
  const fallback = getRoleHome(role);
  if (typeof rawNext !== "string") return fallback;

  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("\r") ||
    trimmed.includes("\n")
  ) {
    return fallback;
  }

  let pathname: string;
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") return fallback;
    pathname = parsed.pathname;
  } catch {
    return fallback;
  }

  if (
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/forbidden"
  ) {
    return fallback;
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return role === "admin" ? trimmed : fallback;
  }

  if (pathname === "/teacher" || pathname.startsWith("/teacher/")) {
    return role === "teacher" || role === "admin" ? trimmed : fallback;
  }

  if (
    pathname === "/dashboard" ||
    pathname === "/learn" ||
    pathname.startsWith("/learn/") ||
    pathname === "/history" ||
    pathname.startsWith("/history/") ||
    pathname.startsWith("/assignments/") ||
    pathname.startsWith("/media/")
  ) {
    return role === "student" ? trimmed : fallback;
  }

  return fallback;
}
