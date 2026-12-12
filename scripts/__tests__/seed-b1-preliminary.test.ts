import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import { discoverB1ContentFiles, parseSeedB1Arguments } from "../seed-b1-preliminary";

describe("seed-b1-preliminary", () => {
  it("parses CLI arguments and enforces --actor when not dry-run", () => {
    expect(() => parseSeedB1Arguments([])).toThrow(/--actor/);
    expect(parseSeedB1Arguments(["--dry-run"])).toEqual({
      dryRun: true,
      actorId: undefined,
      publish: false,
      skipListening: false,
    });
    const parsed = parseSeedB1Arguments([
      "--actor",
      "11111111-1111-4111-8111-111111111111",
      "--publish",
      "--skip-listening",
    ]);
    expect(parsed).toEqual({
      dryRun: false,
      actorId: "11111111-1111-4111-8111-111111111111",
      publish: true,
      skipListening: true,
    });
  });

  it("discovers and validates all 36 B1 Preliminary structured exercise files and item totals", () => {
    const allFiles = discoverB1ContentFiles(process.cwd(), true);
    expect(allFiles).toHaveLength(36);
    expect(allFiles.filter((f) => f.includes("/vocabulary/"))).toHaveLength(24);
    expect(allFiles.filter((f) => f.includes("/grammar/"))).toHaveLength(2);
    expect(allFiles.filter((f) => f.includes("/reading/"))).toHaveLength(6);
    expect(allFiles.filter((f) => f.includes("/listening/"))).toHaveLength(4);

    let totalItems = 0;
    for (const relPath of allFiles) {
      const raw = JSON.parse(readFileSync(resolve(process.cwd(), relPath), "utf8"));
      const parsed = structuredExerciseImportSchema.safeParse(raw);
      expect(parsed.success, `Failed schema validation for ${relPath}`).toBe(true);
      if (parsed.success) {
        totalItems += parsed.data.items.length;
      }
    }

    // 1,947 vocabulary + 216 grammar (7 theory blocks + 5 checkpoint + 204 bank) + 192 reading + 100 listening = 2,455
    expect(totalItems).toBe(2455);
  });
});
