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
async function ensure(db:SupabaseClient, table:string, keys:Record<string,unknown>, values:Record<string,unknown>):Promise<Record<string,unknown>> {
  let query = db.from(table).select("*");
  for (const [k,v] of Object.entries(keys)) query = query.eq(k,v);
  const {data: existing, error} = await query.maybeSingle(); if (error) throw error;
  const row = {...keys, ...values};
  if (!changed(existing, row)) return existing;
  if (protectPublished) throw new Error(`Published exercise would change (${table}); unpublish it explicitly before editing`);
  const {data, error: writeError} = await db.from(table).upsert(row, {onConflict:Object.keys(keys).join(",")}).select().single();
  if (writeError) throw writeError;
  writes++; return data;
}
let writes = 0;
let protectPublished = false;
async function main() {
  const content = contentSchema.parse(JSON.parse(await readFile("content/b1-preliminary/listening-dictation-001.json", "utf8")));
  let wav:Buffer, timingText:string;
  try { wav = await readFile("local-assets/audio/dictation-001.wav"); } catch { throw new Error("Missing local-assets/audio/dictation-001.wav; run pnpm audio:dictation"); }
  try { timingText = await readFile("local-assets/audio/dictation-001.timing.json", "utf8"); } catch { throw new Error("Missing local-assets/audio/dictation-001.timing.json; run pnpm audio:dictation"); }
  const timings = timingSchema.parse(JSON.parse(timingText.replace(/^\uFEFF/, ""))), duration = wavDurationMs(wav);
  assertSegmentsWithinAudio(timings, duration);
  if (timings.length !== content.items.length || timings.some((t,i) => t.position !== content.items[i].position || t.transcriptSha256 !== createHash("sha256").update(content.items[i].transcript).digest("hex") || t.startMs !== (i ? timings[i-1].endMs : 0)) || Math.abs(timings.at(-1)!.endMs - duration) > 1) throw new Error(`Timing entries or transcripts do not match WAV duration ${duration}ms; run pnpm audio:dictation`);
  const pub = getPublicEnv(), env = getServerEnv();
  const db = createClient(pub.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {auth:{persistSession:false, autoRefreshToken:false}});
  const r2 = new S3Client({region:"auto", endpoint:`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials:{accessKeyId:env.R2_ACCESS_KEY_ID, secretAccessKey:env.R2_SECRET_ACCESS_KEY}});
  const hash = createHash("sha256").update(wav).digest("hex");
  let head;
  try { head = await r2.send(new HeadObjectCommand({Bucket:env.R2_BUCKET_NAME, Key:content.audio.objectKey})); } catch (e) { if (!(e && typeof e === "object" && "$metadata" in e && (e.$metadata as {httpStatusCode?:number}).httpStatusCode === 404)) throw e; }
  if (head && (head.Metadata?.sha256 !== hash || head.ContentLength !== wav.length || head.ContentType !== content.audio.mimeType)) throw new Error("Existing R2 object differs from local audio or lacks SHA-256 metadata; reconcile it explicitly before seeding");
  // Do not replace a live recording before the database is safely taken out of publication.
  const course = await ensure(db,"courses",{slug:content.courseSlug},{name:"B1 Preliminary",level:"B1"});
  const skill = await ensure(db,"skills",{code:content.skillCode},{name:"Listening"});
  await ensure(db,"course_skills",{course_id:course.id,skill_id:skill.id},{});
  const exerciseKey = {skill_id:skill.id, slug:content.slug, exercise_type:content.exerciseType};
  const {data: current, error: currentError} = await db.from("exercises").select("*").match(exerciseKey).maybeSingle(); if (currentError) throw currentError;
  protectPublished = current?.is_published === true;
  if (current) {
    const {data: rows, error} = await db.from("exercise_items").select("position").eq("exercise_id", current.id);
    if (error) throw error;
    if (rows.some(row => !content.items.some(item => item.position === row.position))) throw new Error("Exercise has extra items; reconcile explicitly before seeding");
  }
  // 
  if (!head) { await r2.send(new PutObjectCommand({Bucket:env.R2_BUCKET_NAME, Key:content.audio.objectKey, Body:wav, ContentType:content.audio.mimeType, Metadata:{sha256:hash}})); head = await r2.send(new HeadObjectCommand({Bucket:env.R2_BUCKET_NAME, Key:content.audio.objectKey})); writes++; }
  if (head.ContentLength !== wav.length || head.Metadata?.sha256 !== hash || head.ContentType !== content.audio.mimeType) throw new Error("Uploaded audio verification failed");
  const exValues = {title:content.title,instructions:content.instructions,source_provider:content.source.provider,source_url:content.source.sourceUrl,permission_status:content.source.permissionStatus};
  const asset = await ensure(db,"media_assets",{object_key:content.audio.objectKey},{provider:"r2",mime_type:head.ContentType,upload_state:"ready",size_bytes:head.ContentLength,duration_ms:duration});
  const exercise = await ensure(db,"exercises",exerciseKey,{...exValues,is_published:current?.is_published ?? false});
  for (const item of content.items) {
    const t = timings[item.position-1];
    const segment = await ensure(db,"media_segments",{id:segmentId(content.audio.objectKey,item.position)},{media_asset_id:asset.id,position:item.position,start_ms:t.startMs,end_ms:t.endMs});
    const row = await ensure(db,"exercise_items",{exercise_id:exercise.id,position:item.position},{content:{},media_segment_id:segment.id});
    await ensure(db,"answer_keys",{exercise_item_id:row.id},answerRow(item.transcript));
  }
  if (protectPublished && !content.publish) throw new Error("Unpublish the exercise explicitly before changing publish status");
  await ensure(db,"exercises",exerciseKey,{...exValues,is_published:content.publish});
  console.log(`Exercise ${exercise.id}: ${content.items.length} items; ${writes} changes.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error:unknown) => { console.error(error && typeof error === "object" && "message" in error ? String(error.message) : String(error)); process.exitCode = 1; });
