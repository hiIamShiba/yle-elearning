import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import type {
  ResolvedMediaAsset,
  StructuredExerciseImport,
  StructuredExerciseItemPayload,
  StructuredExercisePartPayload,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import {
  buildListeningPaperModel,
  classifyDigitalListening,
  isListeningItemAnswered,
  parsePartThreeNoteLines,
  sanitizeDigitalListeningInstructions,
} from "@/features/exercises/listening/presentation";

function toPayload(
  imp: StructuredExerciseImport,
  opts?: { omitAudioPartIndex?: number },
): StructuredExercisePayload {
  const partIdByKey = new Map<string, string>();
  const parts: StructuredExercisePartPayload[] = imp.parts.map((part, idx) => {
    const id = `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`;
    partIdByKey.set(part.partKey, id);
    const hasAudio = Boolean(part.audioObjectKey) && opts?.omitAudioPartIndex !== idx;
    const audio: ResolvedMediaAsset | null = hasAudio
      ? {
          mediaAssetId: `10000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
          role: "part_audio",
          slotKey: "audio",
          altText: null,
          url: `https://example.r2.local/${part.audioObjectKey}`,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          durationMs: 420_000,
        }
      : null;
    return {
      id,
      partKey: part.partKey,
      position: part.position,
      title: part.title,
      instructions: part.instructions ?? null,
      stimulus: part.stimulus,
      metadata: part.metadata,
      audio,
      stimulusImage: null,
    };
  });

  const items: StructuredExerciseItemPayload[] = imp.items.map((item, idx) => {
    const id = `20000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`;
    const optionImages: Record<string, ResolvedMediaAsset> = {};
    if (item.content.kind === "single_choice") {
      item.content.options.forEach((opt, optIdx) => {
        if (opt.imageObjectKey) {
          optionImages[opt.id] = {
            mediaAssetId: `30000000-0000-4000-8000-${String(idx * 10 + optIdx + 1).padStart(12, "0")}`,
            role: "option_image",
            slotKey: opt.id,
            altText: opt.imageAlt ?? null,
            url: `https://example.r2.local/${opt.imageObjectKey}`,
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            durationMs: null,
          };
        }
      });
    }
    return {
      id,
      partId: partIdByKey.get(item.partKey) ?? null,
      stableKey: item.stableKey,
      position: item.position,
      itemKind: item.itemKind,
      prompt: item.prompt ?? null,
      content: item.content,
      sourceRef: item.sourceRef ?? null,
      optionImages,
    };
  });

  return {
    exerciseId: "90000000-0000-4000-8000-000000000001",
    slug: imp.slug,
    title: imp.title,
    exerciseType: imp.exerciseType,
    instructions: imp.instructions ?? null,
    difficulty: imp.difficulty ?? null,
    settings: imp.settings,
    parts,
    items,
  };
}

function loadPaper(file: string): StructuredExerciseImport {
  return structuredExerciseImportSchema.parse(
    JSON.parse(readFileSync(join(process.cwd(), "content", "b1-preliminary", "listening", file), "utf8")),
  );
}

describe("Digital Listening presentation model", () => {
  it("builds valid models for all four B1 Listening papers with 7/6/6/6 counts, 4 tracks, and 24 mapped Part 3 gaps", () => {
    const files = [
      "listening-test-01.json",
      "listening-test-02.json",
      "listening-test-03.json",
      "listening-test-04.json",
    ];

    let totalGaps = 0;
    for (const file of files) {
      const payload = toPayload(loadPaper(file));
      const built = buildListeningPaperModel(payload);
      expect(built.ok, `${file} failed: ${!built.ok ? built.message : ""}`).toBe(true);
      if (!built.ok) continue;

      expect(built.model.totalQuestions).toBe(25);
      expect(built.model.parts.map((p) => p.items.length)).toEqual([7, 6, 6, 6]);
      expect(built.model.tracks).toHaveLength(4);
      expect(built.model.mediaSequence.split(",")).toHaveLength(4);
      expect(built.model.itemOrder).toHaveLength(25);

      const part3 = built.model.parts[2];
      const gaps = part3.noteLines.flatMap((line) =>
        line.segments.filter((seg) => seg.kind === "gap"),
      );
      expect(gaps.map((g) => g.questionNumber)).toEqual([14, 15, 16, 17, 18, 19]);
      totalGaps += gaps.length;

      // Obsolete (A, B, or C) instructions removed from digital presentation.
      for (const part of built.model.parts) {
        expect(part.instructions).not.toMatch(/\(A,\s*B,?\s*or\s*C\)/i);
      }
    }

    expect(totalGaps).toBe(24);
  });

  it("preserves website/email fragments in Papers 1 and 2 and the non-gap line in Paper 3", () => {
    const p1 = buildListeningPaperModel(toPayload(loadPaper("listening-test-01.json")));
    expect(p1.ok).toBe(true);
    if (p1.ok) {
      const lastLine = p1.model.parts[2].noteLines.at(-1)!;
      expect(lastLine.segments.map((s) => (s.kind === "text" ? s.text : `[${s.questionNumber}]`)).join("")).toBe(
        "Website for more details: www.[19].com",
      );
    }

    const p2 = buildListeningPaperModel(toPayload(loadPaper("listening-test-02.json")));
    expect(p2.ok).toBe(true);
    if (p2.ok) {
      const lastLine = p2.model.parts[2].noteLines.at(-1)!;
      expect(lastLine.segments.map((s) => (s.kind === "text" ? s.text : `[${s.questionNumber}]`)).join("")).toBe(
        "School secretary's email address is k.[19]@school.com",
      );
    }

    const p3 = buildListeningPaperModel(toPayload(loadPaper("listening-test-03.json")));
    expect(p3.ok).toBe(true);
    if (p3.ok) {
      const textLines = p3.model.parts[2].noteLines.map((line) =>
        line.segments.map((s) => (s.kind === "text" ? s.text : `[${s.questionNumber}]`)).join(""),
      );
      expect(textLines).toContain("Second part - practising performance skills");
      expect(textLines.find((l) => l.includes("[17]"))).toBe("Take place at the [17]");
    }
  });

  it("keeps the 2-part fixture on the generic runner and rejects missing audio before Play", () => {
    const fixture = structuredExerciseImportSchema.parse(
      JSON.parse(
        readFileSync(
          join(process.cwd(), "src", "features", "exercises", "contracts", "fixtures", "listening-test.example.json"),
          "utf8",
        ),
      ),
    );
    expect(classifyDigitalListening(toPayload(fixture))).toBe("generic");

    const p1MissingAudio = toPayload(loadPaper("listening-test-01.json"), { omitAudioPartIndex: 2 });
    expect(classifyDigitalListening(p1MissingAudio)).toBe("missing_audio");

    const p1OverrideGeneric = toPayload({
      ...loadPaper("listening-test-01.json"),
      settings: { listeningLayout: "generic" },
    });
    expect(classifyDigitalListening(p1OverrideGeneric)).toBe("generic");
  });

  it("returns null when Part 3 gap markers are missing or duplicated", () => {
    const items = [14, 15, 16, 17, 18, 19].map((n) => ({
      itemId: `id-${n}`,
      stableKey: `q-${n}`,
      questionNumber: n,
      stem: `Line ${n}`,
      maxWords: 2,
    }));

    expect(
      parsePartThreeNoteLines(
        ["Intro line", "A (14) ____", "B (14) ____", "C (16) ____", "D (17) ____", "E (18) ____", "F (19) ____"],
        items,
      ),
    ).toBeNull();
    expect(
      parsePartThreeNoteLines(
        ["Intro line", "A (14) ____", "B (15) ____", "C (16) ____", "D (17) ____", "E (18) ____"],
        items,
      ),
    ).toBeNull();
  });

  it("sanitizes instructions and counts answered responses accurately", () => {
    const sanitized = sanitizeDigitalListeningInstructions(
      1,
      "For each question, choose the correct picture (A, B, or C).",
      { kind: "none" },
    );
    expect(sanitized.instructions).toBe("For each question, choose the correct picture.");

    expect(isListeningItemAnswered(undefined)).toBe(false);
    expect(isListeningItemAnswered({})).toBe(false);
    expect(isListeningItemAnswered({ text: "   " })).toBe(false);
    expect(isListeningItemAnswered({ text: "rainforest" })).toBe(true);
    expect(isListeningItemAnswered({ optionId: "a" })).toBe(true);
  });
});
