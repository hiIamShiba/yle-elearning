import { describe, expect, it } from "vitest";
import { getRoleHome, isKnownRole, sanitizeReturnTo } from "@/lib/auth/workspace-home";

describe("workspace-home", () => {
  it("resolves canonical home per role", () => {
    expect(getRoleHome("student")).toBe("/dashboard");
    expect(getRoleHome("teacher")).toBe("/teacher");
    expect(getRoleHome("admin")).toBe("/admin");
    expect(getRoleHome("unknown")).toBe("/login");
    expect(isKnownRole("student")).toBe(true);
    expect(isKnownRole("owner")).toBe(false);
  });

  it("allows role-appropriate relative return paths", () => {
    expect(sanitizeReturnTo("/learn/courses/b1-preliminary", "student")).toBe(
      "/learn/courses/b1-preliminary",
    );
    expect(sanitizeReturnTo("/teacher/groups/123?saved=1", "teacher")).toBe(
      "/teacher/groups/123?saved=1",
    );
    expect(sanitizeReturnTo("/teacher/exercises/123", "admin")).toBe("/teacher/exercises/123");
    expect(sanitizeReturnTo("/admin/courses/abc", "admin")).toBe("/admin/courses/abc");
  });

  it("rejects open redirects and role-inappropriate destinations", () => {
    expect(sanitizeReturnTo("https://evil.example/steal", "student")).toBe("/dashboard");
    expect(sanitizeReturnTo("//evil.example/steal", "teacher")).toBe("/teacher");
    expect(sanitizeReturnTo("/\\evil.example", "admin")).toBe("/admin");
    expect(sanitizeReturnTo("/teacher/groups", "student")).toBe("/dashboard");
    expect(sanitizeReturnTo("/admin/courses", "teacher")).toBe("/teacher");
    expect(sanitizeReturnTo("/dashboard", "teacher")).toBe("/teacher");
    expect(sanitizeReturnTo("/dashboard", "admin")).toBe("/admin");
    expect(sanitizeReturnTo("/login", "student")).toBe("/dashboard");
    expect(sanitizeReturnTo("/forbidden", "student")).toBe("/dashboard");
  });
});
