import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { seedWorkflow, type SeedStore, type Row } from "../seed-content";
import { gradeDictation } from "@/features/exercises/dictation/scoring";

const key = "courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav";
function fixture() {
  const content = {courseSlug:"b1-preliminary", skillCode:"LISTENING", exerciseType:"dictation",slug:"listening-dictation-001",title:"Title",instructions:"Listen",source:{provider:"original",sourceUrl:null,permissionStatus:"owned"},publish:true,audio:{mimeType:"audio/wav",objectKey:key},items:[{position:1,transcript:"Jasper collects shells."},{position:2,transcript:"Mabel paints villages."}]};
  const wav = Buffer.alloc(2044); wav.write("RIFF"); wav.writeUInt32LE(2036,4); wav.write("WAVEfmt ",8); wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22); wav.writeUInt32LE(1000,24); wav.writeUInt32LE(2000,28); wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34); wav.write("data",36); wav.writeUInt32LE(2000,40);
  const timings = content.items.map((item,i) => ({position:item.position,startMs:i*500,endMs:(i+1)*500,transcriptSha256:createHash("sha256").update(item.transcript).digest("hex")}));
  return {content,wav,timings};
}
class MemoryStore implements SeedStore {
  tables: Record<string, Row[]> = {}; events:string[] = []; object: {sha256:string; size:number; mimeType:string}|null = null; failPut = false; id = 0;
  async find(table:string, keys:Row) { return (this.tables[table] ?? []).find(r => Object.entries(keys).every(([k,v])=>r[k]===v)) ?? null; }
  async list(table:string, keys:Row) { return (this.tables[table] ?? []).filter(r => Object.entries(keys).every(([k,v])=>r[k]===v)); }
  async upsert(table:string, keys:Row, values:Row) {
    const old = await this.find(table,keys); const row = {...(old ?? {id:`id-${++this.id}`}),...keys,...values};
    if (old) Object.assign(old,row); else (this.tables[table] ??= []).push(row);
    this.events.push(`${table}:${table === "exercises" ? row.is_published : "write"}`); return old ?? row;
  }
  async head() { return this.object; }
  async put(_key:string, wav:Buffer, mimeType:string, sha256:string) { this.events.push("object:put"); if (this.failPut) throw new Error("put failed"); this.object = {sha256,size:wav.length,mimeType}; }
}

describe("seed operator workflow", () => {
  it("preserves historical grading keys before any write, while permitting unchanged and unused items", async () => {
    const s = new MemoryStore(), f = fixture();
    await seedWorkflow(s, f);
    const item = s.tables.exercise_items[0];
    const keyRow = (await s.find("answer_keys", { exercise_item_id: item.id }))!;
    const config = { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true } as const;
    const grade = gradeDictation({ expected: f.content.items[0].transcript, response: "jasper collects", config });
    s.tables.attempt_answers = [{ exercise_item_id: item.id, response: { text: "jasper collects" }, score: grade.score }];
    s.events = [];
    await seedWorkflow(s, f);
    expect(s.events).toEqual([]);
    f.content.items[0].transcript = "Different transcript.";
    f.timings[0].transcriptSha256 = createHash("sha256").update(f.content.items[0].transcript).digest("hex");
    f.wav[100] = 1;
    const before = structuredClone({ tables: s.tables, object: s.object });
    await expect(seedWorkflow(s, f)).rejects.toThrow(/attempt answers/i);
    expect(s.events).toEqual([]);
    expect({ tables: s.tables, object: s.object }).toEqual(before);
    f.content.items[0].transcript = "Jasper collects shells.";
    f.timings[0].transcriptSha256 = createHash("sha256").update(f.content.items[0].transcript).digest("hex");
    keyRow.scoring_config = { ...config, ignoreCase: false };
    const configBefore = structuredClone({ tables: s.tables, object: s.object });
    await expect(seedWorkflow(s, f)).rejects.toThrow(/attempt answers/i);
    expect(s.events).toEqual([]);
    expect({ tables: s.tables, object: s.object }).toEqual(configBefore);
    keyRow.scoring_config = config;
    f.content.items[1].transcript = "Mabel paints flowers.";
    f.timings[1].transcriptSha256 = createHash("sha256").update(f.content.items[1].transcript).digest("hex");
    await seedWorkflow(s, f);
    expect((await s.find("answer_keys", { exercise_item_id: s.tables.exercise_items[1].id }))?.answer).toEqual({ transcript: "Mabel paints flowers." });
  });
  it("initially publishes only after all dependent writes", async () => { const s=new MemoryStore(); await seedWorkflow(s,fixture()); expect(s.events.at(-1)).toBe("exercises:true"); expect(s.tables.exercise_items).toHaveLength(2); expect(s.tables.answer_keys).toHaveLength(2); });
  it("repeating the same seed changes no row or object", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.events=[]; await seedWorkflow(s,f); expect(s.events).toEqual([]); });
  it("unpublishes before replacing audio and publishing edited content", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.events=[]; f.content.title="New title"; f.content.items[0].transcript="Jasper collects stones."; f.timings[0].transcriptSha256=createHash("sha256").update(f.content.items[0].transcript).digest("hex"); f.wav[100]=1; await seedWorkflow(s,f); expect(s.events[0]).toBe("exercises:false"); expect(s.events).toContain("object:put"); expect(s.events.at(-1)).toBe("exercises:true"); expect((await s.find("answer_keys",{exercise_item_id:s.tables.exercise_items[0].id}))?.answer).toEqual({transcript:"Jasper collects stones."}); });
  it("honours publish false", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.events=[]; f.content.publish=false; await seedWorkflow(s,f); expect(s.events).toEqual(["exercises:false"]); });
  it("refuses removed positions before any row or audio changes", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); const before=structuredClone({tables:s.tables,object:s.object}); f.content.items.pop(); f.timings.pop(); f.timings[0].endMs=1000; f.wav[100]=1; f.content.title="Changed"; s.events=[]; await expect(seedWorkflow(s,f)).rejects.toThrow(/remov/i); expect(s.events).toEqual([]); expect({tables:s.tables,object:s.object}).toEqual(before); });
  it("refuses removal if attempt answers refer to the item", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.tables.attempt_answers=[{exercise_item_id:s.tables.exercise_items[1].id}]; f.content.items.pop(); f.timings.pop(); f.timings[0].endMs=1000; s.events=[]; await expect(seedWorkflow(s,f)).rejects.toThrow(/attempt/i); expect(s.tables.exercise_items).toHaveLength(2); expect(s.events).not.toContain("exercise_items:delete"); });
  it("leaves the exercise unpublished when replacement fails", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.events=[]; f.wav[100]=1; s.failPut=true; await expect(seedWorkflow(s,f)).rejects.toThrow("put failed"); expect((await s.find("exercises",{slug:f.content.slug}))?.is_published).toBe(false); expect(s.events).toEqual(["exercises:false","object:put"]); });
  it("refuses to overwrite an unrelated object without an owned exercise", async () => { const s=new MemoryStore(); s.object={sha256:"other",size:9,mimeType:"audio/wav"}; await expect(seedWorkflow(s,fixture())).rejects.toThrow(/owned|unrelated/i); expect(s.events).toEqual([]); });
  it("rejects mismatched transcript timing before any write", async () => { const s=new MemoryStore(), f=fixture(); f.content.items[0].transcript="Edited without regenerating."; await expect(seedWorkflow(s,f)).rejects.toThrow(/transcripts/); expect(s.events).toEqual([]); });
  it("can retry an interrupted initial upload", async () => { const s=new MemoryStore(), f=fixture(); s.failPut=true; await expect(seedWorkflow(s,f)).rejects.toThrow("put failed"); expect((await s.find("exercises",{slug:f.content.slug}))?.is_published).toBe(false); s.failPut=false; await seedWorkflow(s,f); expect((await s.find("exercises",{slug:f.content.slug}))?.is_published).toBe(true); });
  it("does not replace audio used by an unrelated exercise", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.tables.exercise_items.push({id:"foreign",exercise_id:"other",position:1,media_segment_id:s.tables.media_segments[0].id}); f.wav[100]=1; s.events=[]; await expect(seedWorkflow(s,f)).rejects.toThrow(/another exercise/); expect(s.events).toEqual([]); });
  it("refuses changed shared segment timing even when audio bytes are unchanged", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.tables.exercise_items.push({id:"foreign",exercise_id:"other",position:1,media_segment_id:s.tables.media_segments[0].id}); const before=structuredClone({tables:s.tables,object:s.object}); f.timings[0].endMs=400; f.timings[1].startMs=400; s.events=[]; await expect(seedWorkflow(s,f)).rejects.toThrow(/another exercise/); expect(s.events).toEqual([]); expect({tables:s.tables,object:s.object}).toEqual(before); });
  it("allows an unchanged shared segment on an otherwise unchanged run", async () => { const s=new MemoryStore(), f=fixture(); await seedWorkflow(s,f); s.tables.exercise_items.push({id:"foreign",exercise_id:"other",position:1,media_segment_id:s.tables.media_segments[0].id}); s.events=[]; await seedWorkflow(s,f); expect(s.events).toEqual([]); });
});
