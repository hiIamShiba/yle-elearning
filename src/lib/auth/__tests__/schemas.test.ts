import { describe, expect, it } from "vitest";

import { firstIssueMessage, loginSchema, signupSchema } from "@/lib/auth/schemas";

const validSignup = {
  displayName: "Robin Fox",
  email: "robin@example.com",
  password: "correct-horse-1",
};

describe("loginSchema", () => {
  it("accepts a well-formed login", () => {
    const parsed = loginSchema.safeParse({ email: "a@b.co", password: "12345678" });
    expect(parsed.success).toBe(true);
  });

  it("trims surrounding whitespace on the email", () => {
    const parsed = loginSchema.parse({ email: "  a@b.co  ", password: "12345678" });
    expect(parsed.email).toBe("a@b.co");
  });

  it("rejects a malformed email", () => {
    const parsed = loginSchema.safeParse({ email: "not-an-email", password: "12345678" });
    expect(parsed.success).toBe(false);
  });

  it("rejects a short password", () => {
    const parsed = loginSchema.safeParse({ email: "a@b.co", password: "short" });
    expect(parsed.success).toBe(false);
  });
});

describe("signupSchema", () => {
  it("accepts a well-formed signup", () => {
    expect(signupSchema.safeParse(validSignup).success).toBe(true);
  });

  it("requires a display name", () => {
    const parsed = signupSchema.safeParse({ ...validSignup, displayName: "   " });
    expect(parsed.success).toBe(false);
  });

  it("rejects a display name over the limit", () => {
    const parsed = signupSchema.safeParse({ ...validSignup, displayName: "x".repeat(61) });
    expect(parsed.success).toBe(false);
  });

  it("rejects a password past bcrypt's 72-byte limit", () => {
    const parsed = signupSchema.safeParse({ ...validSignup, password: "x".repeat(73) });
    expect(parsed.success).toBe(false);
  });

  it("rejects missing fields rather than defaulting them", () => {
    expect(signupSchema.safeParse({}).success).toBe(false);
  });
});

describe("firstIssueMessage", () => {
  it("returns the first issue message for display", () => {
    const parsed = loginSchema.safeParse({ email: "", password: "" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(firstIssueMessage(parsed.error)).toBe("Email is required");
    }
  });

  it("falls back when the error carries no issues", () => {
    const error = { issues: [] } as unknown as Parameters<typeof firstIssueMessage>[0];
    expect(firstIssueMessage(error)).toBe("Please check the form and try again.");
  });
});
