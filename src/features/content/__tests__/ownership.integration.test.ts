import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random()*1e6)}`;
const password = "content-integration-password";
let db: SupabaseClient<Database>;
let teacher: SupabaseClient<Database>;
let other: SupabaseClient<Database>;
let student: SupabaseClient<Database>;
const users: string[] = [];
let courseId="", skillId="", exerciseId="", itemId="";
async function provision(role: string) {
  const email=`content-${role}-${stamp}@example.com`;
  const created=await db.auth.admin.createUser({email,password,email_confirm:true});
  if(created.error || !created.data.user) throw created.error ?? new Error("No user");
  users.push(created.data.user.id);
  const promoted=await db.from("profiles").update({role:role === "other" ? "teacher" : role}).eq("id",created.data.user.id);
  if(promoted.error) throw promoted.error;
  const env=getPublicEnv();
  const client=createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const signed=await client.auth.signInWithPassword({email,password}); if(signed.error) throw signed.error;
  return client;
}
beforeAll(async()=>{
  if(!RUN)return;
  db=getSupabaseAdminClient(); teacher=await provision("teacher"); other=await provision("other"); student=await provision("student");
  const course=await db.from("courses").insert({slug:`ownership-${stamp}`,name:"Ownership course",is_published:true}).select("id").single(); if(course.error)throw course.error; courseId=course.data.id;
  await db.from("teacher_courses").insert({teacher_id:users[0],course_id:courseId});
  const skill=await db.from("skills").insert({code:`CONTENT-${stamp}`,name:"Content security fixture"}).select("id").single(); if(skill.error)throw skill.error; skillId=skill.data.id;
  await db.from("course_skills").insert({course_id:courseId,skill_id:skillId});
  const exercise=await db.from("exercises").insert({course_id:courseId,skill_id:skillId,slug:`content-${stamp}`,title:"Owner draft",exercise_type:"dictation",created_by:users[0]}).select("id").single(); if(exercise.error)throw exercise.error; exerciseId=exercise.data.id;
  const item=await db.from("exercise_items").insert({exercise_id:exerciseId,position:1,content:{}}).select("id").single(); if(item.error)throw item.error; itemId=item.data.id;
  const key=await db.from("answer_keys").insert({exercise_item_id:itemId,answer:{transcript:"Private transcript"},scoring_config:{mode:"word_accuracy",ignoreCase:true,ignorePunctuation:true}}); if(key.error)throw key.error;
},30000);
afterAll(async()=>{if(!RUN)return; if(exerciseId)await db.from("exercises").delete().eq("id",exerciseId); if(skillId)await db.from("skills").delete().eq("id",skillId); if(courseId)await db.from("courses").delete().eq("id",courseId); for(const id of users)await db.auth.admin.deleteUser(id);},30000);
describe.skipIf(!RUN)("content owner authorization as authenticated roles",()=>{
  it("allows owner draft edits but denies other teachers",async()=>{
    const own=await teacher.from("exercises").update({title:"Owner updated"}).eq("id",exerciseId).select("id"); expect(own.error).toBeNull(); expect(own.data).toHaveLength(1);
    const denied=await other.from("exercises").update({title:"Stolen"}).eq("id",exerciseId).select("id"); expect(denied.error).toBeNull(); expect(denied.data).toHaveLength(0);
  });
  it("hides answer keys from nonowners and students",async()=>{
    expect((await teacher.from("answer_keys").select("id").eq("exercise_item_id",itemId)).data).toHaveLength(1);
    expect((await other.from("answer_keys").select("id").eq("exercise_item_id",itemId)).data).toHaveLength(0);
    expect((await student.from("answer_keys").select("id").eq("exercise_item_id",itemId)).data).toHaveLength(0);
  });
  it("denies cross-owner item/key writes and direct publication",async()=>{
    expect((await other.from("exercise_items").update({prompt:"stolen"}).eq("id",itemId).select("id")).data).toHaveLength(0);
    expect((await other.from("answer_keys").update({answer:{transcript:"stolen"}}).eq("exercise_item_id",itemId).select("id")).data).toHaveLength(0);
    expect((await teacher.from("exercises").update({is_published:true}).eq("id",exerciseId)).error).not.toBeNull();
    expect((await teacher.from("exercises").update({created_by:users[1]}).eq("id",exerciseId)).error).not.toBeNull();
  });
  it("denies publication snapshot reads and writes through an authenticated client",async()=>{
    expect((await teacher.rpc("dictation_publication_snapshot", {exercise_id:exerciseId})).error?.code).toBe("42501");
    expect((await teacher.rpc("publish_dictation_snapshot", {exercise_id:exerciseId,expected_snapshot:{}})).error?.code).toBe("42501");
    const env=getPublicEnv();
    const anon=createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    expect((await anon.rpc("dictation_publication_snapshot", {exercise_id:exerciseId})).error?.code).toBe("42501");
    expect((await anon.rpc("publish_dictation_snapshot", {exercise_id:exerciseId,expected_snapshot:{}})).error?.code).toBe("42501");
  });
  it("refuses a stale validated snapshot after an item changes",async()=>{
    const snapshot=await db.rpc("dictation_publication_snapshot",{exercise_id:exerciseId});
    if(snapshot.error || !snapshot.data)throw snapshot.error ?? new Error("No snapshot");
    const changed=await db.from("exercise_items").update({prompt:"Changed during R2 checks"}).eq("id",itemId);
    if(changed.error)throw changed.error;
    const publication=await db.rpc("publish_dictation_snapshot",{exercise_id:exerciseId,expected_snapshot:snapshot.data});
    expect(publication.error).toBeNull(); expect(publication.data).toBe(false);
    expect((await db.from("exercises").select("is_published").eq("id",exerciseId).single()).data?.is_published).toBe(false);
  });
  it("serializes concurrent publication and a newly inserted incomplete item",async()=>{
    const snapshot=await db.rpc("dictation_publication_snapshot",{exercise_id:exerciseId});
    if(snapshot.error || !snapshot.data)throw snapshot.error ?? new Error("No snapshot");
    const [publication, edit]=await Promise.all([
      db.rpc("publish_dictation_snapshot",{exercise_id:exerciseId,expected_snapshot:snapshot.data}),
      db.from("exercise_items").insert({exercise_id:exerciseId,position:2,content:{}}).select("id").single(),
    ]);
    expect(publication.error).toBeNull();
    if(publication.data) {
      expect(edit.error?.code).toBe("55000");
    } else {
      expect(edit.error).toBeNull();
      const fresh=await db.rpc("dictation_publication_snapshot",{exercise_id:exerciseId});
      if(fresh.error || !fresh.data)throw fresh.error ?? new Error("No fresh snapshot");
      expect((await db.rpc("publish_dictation_snapshot",{exercise_id:exerciseId,expected_snapshot:fresh.data})).data).toBe(true);
    }
    expect((await db.from("exercise_items").update({prompt:"Late edit"}).eq("id",itemId)).error?.code).toBe("55000");
    expect((await db.from("answer_keys").update({answer:{transcript:"Late grading change"}}).eq("exercise_item_id",itemId)).error?.code).toBe("55000");
    expect((await db.from("exercise_items").insert({exercise_id:exerciseId,position:3,content:{}})).error?.code).toBe("55000");
  });
});
