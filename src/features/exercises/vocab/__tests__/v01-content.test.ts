import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";

const VOCAB_DIR = join(process.cwd(), "content", "b1-preliminary", "vocabulary");

describe("V01 extracted vocabulary decks", () => {
  const files = readdirSync(VOCAB_DIR).filter((file) => file.endsWith(".json")).sort();

  it("contains all 23 printed topics plus the irregular verbs appendix", () => {
    expect(files).toHaveLength(24);
    expect(files).toContain("vocab-irregular-verbs.json");
    expect(files.filter((file) => file.startsWith("vocab-topic-"))).toHaveLength(23);
  });

  it("validates every deck against structuredExerciseImportSchema and pp. 2-76 source bounds", () => {
    let totalCards = 0;
    for (const file of files) {
      const raw = JSON.parse(readFileSync(join(VOCAB_DIR, file), "utf8")) as unknown;
      const parsed = structuredExerciseImportSchema.safeParse(raw);
      expect(parsed.success, `Schema check failed for ${file}`).toBe(true);
      if (!parsed.success) continue;

      expect(parsed.data.exerciseType).toBe("vocab_deck");
      expect(parsed.data.skillCode).toBe("VOCABULARY");
      expect(parsed.data.source.permissionStatus).toBe("permission-granted");

      for (const item of parsed.data.items) {
        expect(item.sourceRef?.sourceId).toBe("V01");
        expect(item.sourceRef?.page).toBeGreaterThanOrEqual(2);
        expect(item.sourceRef?.page).toBeLessThanOrEqual(76);
      }
      totalCards += parsed.data.items.length;
    }
    expect(totalCards).toBe(1947);
  });
});
