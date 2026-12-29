import { describe, expect, it } from "vitest";
import { buildListeningDictation } from "../build-listening-dictation";

function fixture(partNumber = 1) {
  const slug = "listening-test-01";
  const parts = [1, 2, 3, 4].map(position => ({
    position,
    partKey: `part-${position}`,
    title: `Part ${position}`,
    audioObjectKey: `courses/b1-preliminary/LISTENING/${slug}/audio/sample-${position}.mp3`,
  }));
  const part = parts[partNumber - 1];
  const source = {
    provider: "Example Studio",
    sourceUrl: null,
    permissionStatus: "owned",
    attribution: "Recording by Example Studio.",
  };
  const paper = {
    courseSlug: "b1-preliminary",
    skillCode: "LISTENING",
    exerciseType: "listening_test",
    slug,
    title: "Example paper",
    source,
    parts,
    items: Array.from({ length: 25 }, (_, i) => ({
      stableKey: `q-${i + 1}`,
      partKey: i < 7 ? "part-1" : i < 13 ? "part-2" : i < 19 ? "part-3" : "part-4",
      position: i + 1,
      itemKind: "question",
      sourceRef: { sourceId: "example", questionNumber: i + 1 },
      content: { kind: "short_text", stem: "What is the colour?" },
      answerKey: {
        answer: { acceptedAnswers: ["green"] },
        scoringConfig: { mode: "normalized_text", ignoreCase: true, ignorePunctuation: true, trimWhitespace: true },
      },
    })),
  };
  const questions = paper.items.filter(item => item.partKey === part.partKey);
  const passages = questions.map((item, i) => ({
    id: `topic-${i + 1}`, questions: [item.position], firstPosition: i + 1, lastPosition: i + 1,
  }));
  const lines = passages.map((passage, i) => ({
    include: true,
    passageId: passage.id,
    position: i + 1,
    startMs: 1000 + i * 2000,
    endMs: 3000 + i * 2000,
    speaker: "Speaker A",
    reviewer: "First teacher",
    transcript: `I counted ${i + 1} green leaves.`,
    notes: "Verified",
  }));
  const durationMs = lines.at(-1)!.endMs + 1000;
  const sheet = {
    paperSlug: slug,
    partKey: part.partKey,
    objectKey: part.audioObjectKey,
    durationMs,
    permission: {
      reference: "Agreement 1",
      reviewer: "Owner",
      attribution: source.attribution,
      uses: ["playback", "transcription", "grading", "feedback", "study"],
    },
    coverageReviewer: "Second teacher",
    instructions: "Type the words you hear.",
    passages,
    rows: [
      { include: false, startMs: 0, endMs: 1000, reason: "Directions", reviewer: "First teacher" },
      ...lines,
      { include: false, startMs: durationMs - 1000, endMs: durationMs, reason: "Repeat", reviewer: "First teacher" },
    ],
  };
  const asset = {
    objectKey: sheet.objectKey, exerciseSlug: slug, partKey: part.partKey, durationMs,
    assetKind: "audio", mimeType: "audio/mpeg",
  };
  const manifest = { assets: [asset] };
  const build = () => buildListeningDictation(sheet, paper, manifest);
  return { sheet, paper, manifest, asset, lines, build };
}

describe("buildListeningDictation", () => {
  it.each([1, 2, 3, 4])("builds deterministic canonical lessons for Part %i", part => {
    const { build, sheet, lines } = fixture(part);
    const result = build();
    expect(build()).toEqual(result);
    expect(result.lessons).toEqual([{
      courseSlug: "b1-preliminary",
      skillCode: "LISTENING",
      exerciseType: "dictation",
      slug: `listening-test-01-part-${part}-dictation`,
      title: `PET Listening Test 1 · Part ${part} · Dictation`,
      instructions: "Type the words you hear.\n\nRecording by Example Studio.",
      source: { provider: "Example Studio", sourceUrl: null, permissionStatus: "owned" },
      audio: { objectKey: sheet.objectKey },
      items: lines.map(({ position, startMs, endMs, transcript }) => ({
        position, startMs, endMs, transcript,
        scoring: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true },
      })),
    }]);
    expect(result.review.rows).toEqual(sheet.rows);
  });

  it("flags repeated words across sections while keeping both approved lines", () => {
    const { sheet, paper, manifest, lines } = fixture(4);
    lines[3].transcript = "I COUNTED 1 green leaves!";
    sheet.passages[0].questions.push(21);
    sheet.passages[1].questions = [];
    const sections = [
      { firstPassage: "topic-1", lastPassage: "topic-3" },
      { firstPassage: "topic-4", lastPassage: "topic-6" },
    ];
    const { lessons, review } = buildListeningDictation({ ...sheet, sections }, paper, manifest);
    expect(review.repeatedWording).toEqual([[1, 4]]);
    expect(lessons.map(lesson => lesson.slug)).toEqual([
      "listening-test-01-part-4-dictation-section-01",
      "listening-test-01-part-4-dictation-section-02",
    ]);
    expect(lessons[1].title).toContain("lines 4–6");
    expect(lessons[1].items[0]).toMatchObject({ position: 1, startMs: 7000, transcript: lines[3].transcript });
    sections[1].firstPassage = "topic-3";
    expect(() => buildListeningDictation({ ...sheet, sections }, paper, manifest)).toThrow(/overlap/);
    sections[1].firstPassage = "topic-5";
    expect(() => buildListeningDictation({ ...sheet, sections }, paper, manifest)).toThrow(/gaps/);
  });

  it.each([
    ["wrong paper", { paperSlug: "listening-test-02" }],
    ["wrong part", { partKey: "part-2" }],
    ["wrong key", { objectKey: "other.mp3" }],
    ["wrong duration", { durationMs: 30000 }],
    ["missing second reviewer", { coverageReviewer: "" }],
    ["same reviewer", { coverageReviewer: "First teacher" }],
  ])("rejects %s", (_, change) => {
    const { sheet, paper, manifest } = fixture();
    expect(() => buildListeningDictation({ ...sheet, ...change }, paper, manifest)).toThrow();
  });

  it.each([
    ["wrong key", { objectKey: "other.mp3" }],
    ["wrong part", { partKey: "part-2" }],
    ["wrong paper", { exerciseSlug: "listening-test-03" }],
    ["wrong kind", { assetKind: "image" }],
    ["unknown duration", { durationMs: null }],
  ])("rejects a manifest with %s", (_, change) => {
    const { asset, build } = fixture();
    Object.assign(asset, change);
    expect(build).toThrow(/recording/);
  });

  it("rejects duplicate asset keys", () => {
    const { manifest, asset, build } = fixture();
    manifest.assets.push(asset);
    expect(build).toThrow(/Duplicate/);
  });

  it("requires permission for every use and matching attribution", () => {
    const { sheet, paper, build } = fixture();
    sheet.permission.uses[4] = "grading";
    expect(build).toThrow(/permitted uses/);
    sheet.permission.uses[4] = "study";
    sheet.permission.attribution = "Wrong credit";
    expect(build).toThrow(/attribution/);
    sheet.permission.attribution = paper.source.attribution;
    paper.source.permissionStatus = "reference-only";
    expect(build).toThrow(/permission|permitted/);
  });

  it.each([
    ["overlap", { startMs: 900 }],
    ["unexplained gap", { startMs: 1001 }],
    ["out of bounds", { endMs: 20000 }],
    ["zero length", { endMs: 1000 }],
    ["position gap", { position: 2 }],
    ["missing review", { reviewer: "" }],
    ["empty transcript", { transcript: "..." }],
    ["wrong passage", { passageId: "topic-2" }],
  ])("rejects a line with %s", (_, change) => {
    const { lines, build } = fixture();
    Object.assign(lines[0], change);
    expect(build).toThrow();
  });

  it("requires an explanation for every excluded interval", () => {
    const { sheet, build } = fixture();
    Object.assign(sheet.rows[0], { reason: " " });
    expect(build).toThrow(/reason/);
  });

  it("rejects missing, duplicate and reordered passages", () => {
    const { sheet, build } = fixture();
    const passage = sheet.passages[1];
    passage.questions = [1];
    expect(build).toThrow(/Questions/);
    passage.questions = [2];
    passage.id = "topic-1";
    expect(build).toThrow(/unique/);
    passage.id = "topic-2";
    sheet.passages.pop();
    expect(build).toThrow(/Coverage/);
  });

  it("requires splitting at a passage boundary above 200 lines", () => {
    const { sheet, paper, manifest, lines, asset, build } = fixture();
    const extra = Array.from({ length: 194 }, (_, i) => ({
      ...lines[6], position: 8 + i, startMs: 15000 + i * 2000, endMs: 17000 + i * 2000,
    }));
    sheet.passages[6].lastPosition = 201;
    sheet.durationMs = asset.durationMs = extra.at(-1)!.endMs;
    sheet.rows.splice(-1, 1, ...extra);
    expect(build).toThrow(/200/);
    const sections = [
      { firstPassage: "topic-1", lastPassage: "topic-1" },
      { firstPassage: "topic-2", lastPassage: "topic-7" },
    ];
    const { lessons } = buildListeningDictation({ ...sheet, sections }, paper, manifest);
    expect(lessons.map(lesson => lesson.items.length)).toEqual([1, 200]);
  });
});
