/** Seed trusted tracked content. Unlike browser uploads, its stable object key permits
 * reproducible edits; browser callers must always receive freshly minted keys. */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
// Node's native TypeScript runner needs the extension; this standalone script
// does not use the application's alias-aware bundler.
// @ts-expect-error TS5097: required for the native Node entry point
import { getPublicEnv, getServerEnv } from "../src/lib/env.ts";

const text = z.string().trim().min(1);
export const contentSchema = z.object({
  courseSlug: text.regex(/^[a-z0-9-]+$/), skillCode: text.regex(/^[A-Z]+$/), exerciseType: z.literal("dictation"),
  slug: text.regex(/^[a-z0-9-]+$/), title: text, instructions: text,
  source: z.object({provider: text, sourceUrl: z.string().url().nullable(), permissionStatus: z.enum(["owned", "licensed", "permission-granted"])}),
  publish: z.boolean(), audio: z.object({mimeType: z.literal("audio/wav"), objectKey: text}),
  items: z.array(z.object({position: z.number().int().positive(), transcript: text})).min(1),
}).superRefine((c, ctx) => {
  const prefix = `courses/${c.courseSlug}/${c.skillCode}/${c.slug}/audio/`;
  if (!c.audio.objectKey.startsWith(prefix) || !/^[a-f0-9-]{36}\.wav$/.test(c.audio.objectKey.slice(prefix.length))) ctx.addIssue({code:"custom", message:"Invalid audio object key"});
  if (c.items.some((item, i) => item.position !== i + 1)) ctx.addIssue({code:"custom", message:"Item positions must be consecutive"});
});
const timingSchema = z.array(z.object({position:z.number().int().positive(), startMs:z.number().int().nonnegative(), endMs:z.number().int().positive(), transcriptSha256:z.string().regex(/^[a-f0-9]{64}$/)})).min(1);
export function wavDurationMs(b: Buffer): number {
  if (b.length < 12 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE" || b.readUInt32LE(4) + 8 !== b.length) throw new Error("Invalid RIFF WAV");
  let rate = 0, bytes = -1;
  for (let i = 12; i < b.length;) {
    if (i + 8 > b.length) throw new Error("Truncated WAV chunk");
    const name = b.toString("ascii", i, i + 4), size = b.readUInt32LE(i + 4), start = i + 8;
    if (start + size + (size % 2) > b.length) throw new Error("Truncated WAV chunk");
    if (name === "fmt ") { if (size < 16 || b.readUInt16LE(start) !== 1) throw new Error("WAV must be PCM"); rate = b.readUInt32LE(start + 8); }
    if (name === "data") { if (bytes !== -1) throw new Error("Multiple data chunks"); bytes = size; }
    i = start + size + size % 2;
  }
  if (!rate || bytes <= 0) throw new Error("Missing WAV format or data");
  return Math.round(bytes / rate * 1000);
}
export function assertSegmentsWithinAudio(segments: {startMs:number; endMs:number}[], durationMs:number) {
  let previous = 0;
  for (const s of segments) {
    if (s.endMs > durationMs) throw new Error(`Segment end ${s.endMs} exceeds duration ${durationMs}`);
    if (s.startMs < previous || s.startMs < 0 || s.endMs <= s.startMs) throw new Error("Segments must be ordered and non-overlapping");
    previous = s.endMs;
  }
}
export function segmentId(key:string, position:number) {
  const hash = createHash("sha256").update(JSON.stringify([key, position])).digest("hex").slice(0, 32).split("");
  hash[12] = "5"; hash[16] = ((parseInt(hash[16], 16) & 3) | 8).toString(16);
  const s = hash.join(""); return `${s.slice(0,8)}-${s.slice(8,12)}-${s.slice(12,16)}-${s.slice(16,20)}-${s.slice(20)}`;
}
export function answerRow(transcript:string) { return {answer:{transcript}, scoring_config:{mode:"word_accuracy", ignoreCase:true, ignorePunctuation:true}}; }
function canonical(value:unknown):string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}
export function changed(existing:Record<string,unknown> | null, desired:Record<string,unknown>) { return !existing || Object.entries(desired).some(([k,v]) => canonical(existing[k]) !== canonical(v)); }
export type Row = Record<string, unknown>;
export interface SeedStore {
  find(table:string, keys:Row):Promise<Row|null>;
  list(table:string, keys:Row):Promise<Row[]>;
  upsert(table:string, keys:Row, values:Row):Promise<Row>;
  head(key:string):Promise<{sha256?:string; size?:number; mimeType?:string}|null>;
  put(key:string, wav:Buffer, mimeType:string, sha256:string):Promise<void>;
}
function validated(input:{content:unknown; timings:unknown; wav:Buffer}) {
  const content = contentSchema.parse(input.content), timings = timingSchema.parse(input.timings), duration = wavDurationMs(input.wav);
  assertSegmentsWithinAudio(timings, duration);
  if (timings.length !== content.items.length || timings.some((t,i) => t.position !== content.items[i].position || t.transcriptSha256 !== createHash("sha256").update(content.items[i].transcript).digest("hex") || t.startMs !== (i ? timings[i-1].endMs : 0)) || Math.abs(timings.at(-1)!.endMs - duration) > 1) throw new Error(`Timing entries or transcripts do not match WAV duration ${duration}ms; run pnpm audio:dictation`);
  return {content,timings,duration,hash:createHash("sha256").update(input.wav).digest("hex")};
}
/** Operates only on the one tracked exercise and its deterministic segment IDs. */
export async function seedWorkflow(store:SeedStore, input:{content:unknown; timings:unknown; wav:Buffer}) {
  const {content:c,timings,duration,hash} = validated(input);
  const key = c.audio.objectKey;
  // Exercise settings can be student-readable; never put the private object key there.
  const ownerMarker = createHash("sha256").update(key).digest("hex");
  const [course,skill,asset,head] = await Promise.all([
    store.find("courses",{slug:c.courseSlug}), store.find("skills",{code:c.skillCode}),
    store.find("media_assets",{object_key:key}), store.head(key),
  ]);
  const exerciseKey = course && skill ? { course_id: course.id, skill_id: skill.id, slug: c.slug, exercise_type: c.exerciseType } : null;
  const exercise = exerciseKey ? await store.find("exercises",exerciseKey) : null;
  const oldItems = exercise ? await store.list("exercise_items",{exercise_id:exercise.id}) : [];
  const settings = exercise?.settings && typeof exercise.settings === "object" && !Array.isArray(exercise.settings) ? exercise.settings as Row : {};
  // Older Task 5 seeds have no marker; deterministic segment links to this asset
  // establish ownership without claiming arbitrary exercises with the same slug.
  const legacySegments = await Promise.all(oldItems.map(item => store.find("media_segments",{id:segmentId(key,Number(item.position))})));
  const legacyOwned = !!asset && oldItems.length > 0 && oldItems.every((item,i) => item.media_segment_id === segmentId(key, Number(item.position)) && legacySegments[i]?.media_asset_id === asset.id);
  const owned = !!exercise && (settings.seed_content_id === ownerMarker || legacyOwned);
  if (exercise && !owned) throw new Error("Existing exercise is not demonstrably seed-owned; refusing to modify it");
  if (!owned && (head || asset)) throw new Error("Existing object or asset is not demonstrably seed-owned; refusing to overwrite it");
  const stale = oldItems.filter(item => !c.items.some(next => next.position === item.position));
  for (const item of stale) {
    if ((await store.list("attempt_answers",{exercise_item_id:item.id})).length) throw new Error(`Cannot remove item position ${item.position}: attempt answers reference it`);
  }
  if (stale.length) throw new Error(`Cannot remove item position ${stale.map(item => item.position).join(", ")}: atomic history-preserving deletion is unavailable`);
  const exValues = {title:c.title,instructions:c.instructions,source_provider:c.source.provider,source_url:c.source.sourceUrl,permission_status:c.source.permissionStatus,settings:{...settings,seed_content_id:ownerMarker}};
  const assetValues = {provider:"r2",mime_type:c.audio.mimeType,upload_state:"ready",size_bytes:input.wav.length,duration_ms:duration};
  const audioChanged = !head || head.sha256 !== hash || head.size !== input.wav.length || head.mimeType !== c.audio.mimeType;
  if (audioChanged && asset) {
    for (const segment of await store.list("media_segments",{media_asset_id:asset.id})) {
      const uses = await store.list("exercise_items",{media_segment_id:segment.id});
      if (uses.some(item => item.exercise_id !== exercise?.id)) throw new Error("Cannot replace audio: another exercise references this asset");
    }
  }
  let dirty = audioChanged || changed(course,{slug:c.courseSlug,name:"B1 Preliminary",level:"B1"}) || changed(skill,{code:c.skillCode,name:"Listening"}) || changed(asset,assetValues) || changed(exercise,{...exValues,is_published:c.publish});
  if (course && skill && !await store.find("course_skills",{course_id:course.id,skill_id:skill.id})) dirty = true;
  const records = await Promise.all(c.items.map(async (item,i) => {
    const segment = await store.find("media_segments",{id:segmentId(key,item.position)});
    if (segment && segment.media_asset_id !== asset?.id) throw new Error(`Segment position ${item.position} belongs to another asset`);
    const row = oldItems.find(r => r.position === item.position) ?? null;
    const answer = row ? await store.find("answer_keys",{exercise_item_id:row.id}) : null;
    if (row && changed(answer,answerRow(item.transcript)) && (await store.list("attempt_answers",{exercise_item_id:row.id})).length) {
      throw new Error(`Cannot change grading key for item position ${item.position}: attempt answers reference it`);
    }
    const segmentValues = {media_asset_id:asset?.id,position:item.position,start_ms:timings[i].startMs,end_ms:timings[i].endMs};
    if (segment && changed(segment,segmentValues)) {
      const uses = await store.list("exercise_items",{media_segment_id:segment.id});
      if (uses.some(use => use.exercise_id !== exercise?.id)) throw new Error(`Cannot change segment position ${item.position}: another exercise references it`);
    }
    if (changed(segment,segmentValues) || changed(row,{content:{},media_segment_id:segment?.id}) || changed(answer,answerRow(item.transcript))) dirty = true;
    return {item,segment,row,answer,segmentValues};
  }));
  if (!dirty) return {exerciseId:exercise?.id,changes:0};
  let writes = 0;
  async function ensure(table:string, keys:Row, values:Row) {
    const old = await store.find(table,keys);
    if (!changed(old,{...keys,...values})) return old!;
    writes++; return store.upsert(table,keys,values);
  }
  // No destructive change occurs until publication has been revoked. Any later
  // failure deliberately leaves the exercise unpublished for operator repair.
  if (exercise?.is_published) await ensure("exercises",exerciseKey!,{is_published:false});
  const newCourse = await ensure("courses",{slug:c.courseSlug},{name:"B1 Preliminary",level:"B1"});
  const newSkill = await ensure("skills",{code:c.skillCode},{name:"Listening"});
  await ensure("course_skills",{course_id:newCourse.id,skill_id:newSkill.id},{});
  const newKey = { course_id: newCourse.id, skill_id: newSkill.id, slug: c.slug, exercise_type: c.exerciseType };
  const newExercise = await ensure("exercises",newKey,{...exValues,is_published:false});
  if (audioChanged) {
    await store.put(key,input.wav,c.audio.mimeType,hash); writes++;
    const verified = await store.head(key);
    if (!verified || verified.sha256 !== hash || verified.size !== input.wav.length || verified.mimeType !== c.audio.mimeType) throw new Error("Uploaded audio verification failed");
  }
  const newAsset = await ensure("media_assets",{object_key:key},assetValues);
  for (const {item,segmentValues} of records) {
    const segment = await ensure("media_segments",{id:segmentId(key,item.position)},{...segmentValues,media_asset_id:newAsset.id});
    const row = await ensure("exercise_items",{exercise_id:newExercise.id,position:item.position},{content:{},media_segment_id:segment.id});
    await ensure("answer_keys",{exercise_item_id:row.id},answerRow(item.transcript));
  }
  if (c.publish) await ensure("exercises",newKey,{is_published:true});
  return {exerciseId:newExercise.id,changes:writes};
}
export function makeStore(db:SupabaseClient, r2:S3Client, bucket:string):SeedStore {
  return {
    async find(table,keys) {
      let q = db.from(table).select("*"); for (const [k,v] of Object.entries(keys)) q = q.eq(k,v);
      const {data,error} = await q.maybeSingle(); if (error) throw error; return data;
    },
    async list(table,keys) {
      let q = db.from(table).select("*"); for (const [k,v] of Object.entries(keys)) q = q.eq(k,v);
      const {data,error} = await q; if (error) throw error; return data ?? [];
    },
    async upsert(table,keys,values) {
      const existing = await this.find(table,keys);
      if (existing) {
        let q = db.from(table).update(values); for (const [k,v] of Object.entries(keys)) q = q.eq(k,v);
        const {data,error} = await q.select().single(); if (error) throw error; return data;
      }
      const {data,error} = await db.from(table).insert({...keys,...values}).select().single(); if (error) throw error; return data;
    },
    async head(key) {
      try { const h = await r2.send(new HeadObjectCommand({Bucket:bucket,Key:key})); return {sha256:h.Metadata?.sha256,size:h.ContentLength,mimeType:h.ContentType}; }
      catch(e) { if (e && typeof e === "object" && "$metadata" in e && (e.$metadata as {httpStatusCode?:number}).httpStatusCode === 404) return null; throw e; }
    },
    async put(key,wav,mimeType,sha256) { await r2.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:wav,ContentType:mimeType,Metadata:{sha256}})); },
  };
}
async function main() {
  const content = JSON.parse(await readFile("content/b1-preliminary/listening-dictation-001.json", "utf8"));
  let wav:Buffer, timingText:string;
  try { wav = await readFile("local-assets/audio/dictation-001.wav"); } catch { throw new Error("Missing local-assets/audio/dictation-001.wav; run pnpm audio:dictation"); }
  try { timingText = await readFile("local-assets/audio/dictation-001.timing.json", "utf8"); } catch { throw new Error("Missing local-assets/audio/dictation-001.timing.json; run pnpm audio:dictation"); }
  const input = {content,wav,timings:JSON.parse(timingText.replace(/^\uFEFF/, ""))};
  validated(input); // All local inputs before any remote access or mutation.
  const pub = getPublicEnv(), env = getServerEnv();
  const db = createClient(pub.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {auth:{persistSession:false, autoRefreshToken:false}});
  const r2 = new S3Client({region:"auto", endpoint:`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials:{accessKeyId:env.R2_ACCESS_KEY_ID, secretAccessKey:env.R2_SECRET_ACCESS_KEY}});
  const result = await seedWorkflow(makeStore(db,r2,env.R2_BUCKET_NAME),input);
  if (process.argv.includes("--publish-study")) {
    const { data: exercise, error } = await db.from("exercises")
      .select("content_revision").eq("id", result.exerciseId).single();
    if (error) throw error;
    const approved = contentSchema.parse(content);
    const publication = await db.rpc("publish_dictation_study", {
      p_exercise_id: result.exerciseId,
      p_content_revision: exercise.content_revision,
      p_enabled: true,
      p_lines: approved.items.map(item => ({ position: item.position, study_text: item.transcript })),
    });
    if (publication.error) throw publication.error;
    console.log("Published the study transcript for the current exercise revision.");
  }
  console.log(`Exercise ${result.exerciseId}: ${content.items.length} items; ${result.changes} changes.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error:unknown) => { console.error(error && typeof error === "object" && "message" in error ? String(error.message) : String(error)); process.exitCode = 1; });
