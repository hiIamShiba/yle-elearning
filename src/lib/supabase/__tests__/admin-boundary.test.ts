import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The service role key bypasses RLS. If a Client Component could reach it, the entire
 * authorization model would be decorative. This walks the source tree and fails if any
 * client module imports it.
 *
 * Cheap to run and worth keeping: nothing in the type system prevents this mistake.
 */

const ADMIN_MODULE = "@/lib/supabase/admin";

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else if (/\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function isClientComponent(source: string): boolean {
  return /^\s*(["'])use client\1/m.test(source);
}

describe("service role boundary", () => {
  const files = walk(join(process.cwd(), "src"));

  it("finds client components to check", () => {
    const clientFiles = files.filter((f) => isClientComponent(readFileSync(f, "utf8")));
    expect(clientFiles.length).toBeGreaterThan(0);
  });

  it("no client component imports the admin client", () => {
    const offenders: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (isClientComponent(source) && source.includes(ADMIN_MODULE)) {
        offenders.push(file.replace(process.cwd(), ""));
      }
    }

    expect(offenders).toEqual([]);
  });

  it("no client component reads SUPABASE_SERVICE_ROLE_KEY", () => {
    const offenders: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (isClientComponent(source) && source.includes("SUPABASE_SERVICE_ROLE_KEY")) {
        offenders.push(file.replace(process.cwd(), ""));
      }
    }

    expect(offenders).toEqual([]);
  });
});
