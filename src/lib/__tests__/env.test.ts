import { describe, expect, it } from "vitest";

import { getPublicEnv } from "@/lib/env";

describe("getPublicEnv", () => {
  it("parses valid public environment values", () => {
    const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const previousKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";

    try {
      const env = getPublicEnv();
      expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe(
        "https://example.supabase.co",
      );
      expect(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe(
        "sb_publishable_test",
      );
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previousKey;
    }
  });

  it("throws when required public variables are missing", () => {
    const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

    process.env.NEXT_PUBLIC_SUPABASE_URL = undefined;

    try {
      expect(() => getPublicEnv()).toThrow(/Invalid environment/);
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    }
  });
});
