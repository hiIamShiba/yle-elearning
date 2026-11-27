import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { wavDurationMs, assertSegmentsWithinAudio, segmentId, contentSchema, answerRow, changed } from "../seed-content";

function wav() {
  const b = Buffer.alloc(12 + 8 + 4 + 8 + 16 + 8 + 44100);
  b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVE", 8);
  b.write("JUNK", 12); b.writeUInt32LE(4, 16);
  b.write("fmt ", 24); b.writeUInt32LE(16, 28); b.writeUInt16LE(1, 32);
  b.writeUInt16LE(1, 34); b.writeUInt32LE(44100, 36); b.writeUInt32LE(88200, 40); b.writeUInt16LE(2, 44); b.writeUInt16LE(16, 46);
  b.write("data", 48); b.writeUInt32LE(44100, 52); return b;
}
describe("seed validation", () => {
  it("keeps transcript words distinct from app source and instructions", () => {
    const files = (dir:string):string[] => readdirSync(dir,{withFileTypes:true}).flatMap(e => e.isDirectory() ? files(join(dir,e.name)) : /\.(tsx?|css)$/.test(e.name) ? [join(dir,e.name)] : []);
    const content = JSON.parse(readFileSync("content/b1-preliminary/listening-dictation-001.json","utf8"));
    const ui = content.instructions + " " + files("src/app").map(file => readFileSync(file,"utf8")).join(" ");
    for (const item of content.items) for (const word of item.transcript.match(/[A-Za-z]+/g) ?? []) expect(ui).not.toMatch(new RegExp(`\\b${word}\\b`,"i"));
  });
  it("uses RIFF chunks and byte rate for duration", () => expect(wavDurationMs(wav())).toBe(500));
  it("rejects truncated WAV", () => expect(() => wavDurationMs(wav().subarray(0, 100))).toThrow());
  it("rejects invalid RIFF headers", () => { const b = wav(); b.write("NOPE", 0); expect(() => wavDurationMs(b)).toThrow(); });
  it("rejects an audio chunk that exceeds the file", () => { const b = wav(); b.writeUInt32LE(999999, 52); expect(() => wavDurationMs(b)).toThrow(); });
  it("rejects an empty segment", () => expect(() => assertSegmentsWithinAudio([{startMs: 10, endMs: 10}], 500)).toThrow());
  it("treats JSON objects with reordered keys as unchanged", () => expect(changed({config:{a:1,b:2}}, {config:{b:2,a:1}})).toBe(false));
  it("validates segment bounds and ordering", () => {
    expect(() => assertSegmentsWithinAudio([{ startMs: 0, endMs: 9000 }], 8000)).toThrow(/9000.*8000/);
    expect(() => assertSegmentsWithinAudio([{startMs: 0, endMs: 500}, {startMs: 499, endMs: 800}], 800)).toThrow();
    expect(() => assertSegmentsWithinAudio([{startMs: 0, endMs: 800}], 800)).not.toThrow();
  });
  it("assigns stable distinct IDs per key and position", () => {
    expect(segmentId("a", 1)).toBe(segmentId("a", 1));
    expect(new Set([segmentId("a", 1), segmentId("a", 2), segmentId("b", 1)]).size).toBe(3);
  });
  it("maps answers and scoring", () => expect(answerRow("hello")).toEqual({ answer: { transcript: "hello" }, scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true } }));
  it("rejects invalid rights, transcripts, and paths", () => {
    const c = {courseSlug:"b1-preliminary", skillCode:"LISTENING", exerciseType:"dictation", slug:"listening-dictation-001", title:"Title", instructions:"Instructions", source:{provider:"original", sourceUrl:null, permissionStatus:"owned"}, publish:true, audio:{mimeType:"audio/wav",objectKey:"courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav"}, items:[{position:1,transcript:"hello"}]};
    expect(contentSchema.safeParse(c).success).toBe(true);
    expect(contentSchema.safeParse({...c, source:{provider:"original",sourceUrl:null}}).success).toBe(false);
    expect(contentSchema.safeParse({...c, items:[{position:1,transcript:" "}]}).success).toBe(false);
    expect(contentSchema.safeParse({...c, audio:{...c.audio, objectKey:"courses/other/file.wav"}}).success).toBe(false);
  });
  it("does not update identical rows", () => {
    expect(changed({id:"1", answer:{transcript:"hi"}}, {answer:{transcript:"hi"}})).toBe(false);
    expect(changed({answer:{transcript:"hi"}}, {answer:{transcript:"bye"}})).toBe(true);
  });
});
