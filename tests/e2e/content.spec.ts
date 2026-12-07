import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { randomUUID } from "node:crypto";
import { CopyObjectCommand } from "@aws-sdk/client-s3";
import { getR2BucketName, getR2Client } from "@/lib/r2/client";
import { deleteObject } from "@/lib/media/storage";
const RUN=process.env.E2E_AUTH === "1";
test.describe("teacher content workspace",()=>{
  test.skip(!RUN,"Set E2E_AUTH=1 for live content flows");
  test("creates a draft, validates audio, and publishes to students when live audio is enabled",async({page})=>{
    test.setTimeout(120000);
    page.setDefaultTimeout(15000);
    const stamp=`${Date.now()}-${Math.floor(Math.random()*1e6)}`;
    const email=`e2e-content-${stamp}@example.com`, password="content-e2e-password";
    const db=getSupabaseAdminClient();
    const user=await db.auth.admin.createUser({email,password,email_confirm:true});
    if(user.error || !user.data.user)throw user.error ?? new Error("No test user");
    const userId=user.data.user.id;
    let skillId="", courseId="", assetId="", objectKey="", studentId="";
    try {
      const promoted=await db.from("profiles").update({role:"teacher"}).eq("id",userId); if(promoted.error)throw promoted.error;
      const skill=await db.from("skills").insert({code:`CONTENT-${stamp}`,name:`Content test skill ${stamp}`}).select("id").single(); if(skill.error)throw skill.error; skillId=skill.data.id;
      const course=await db.from("courses").insert({slug:`content-${stamp}`,name:`Content course ${stamp}`,is_published:true}).select("id").single(); if(course.error)throw course.error; courseId=course.data.id;
      const link=await db.from("course_skills").insert({course_id:courseId,skill_id:skillId}); if(link.error)throw link.error;
      const tc=await db.from("teacher_courses").insert({teacher_id:userId,course_id:courseId}); if(tc.error)throw tc.error;
      await page.goto("/login"); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill(password); await page.getByRole("button",{name:"Sign in",exact:true}).click(); await expect(page).toHaveURL(/\/teacher$/);
      await page.getByRole("link",{name:"Create exercise",exact:true}).click();
      await page.getByLabel("Exercise title").fill(`Content test ${stamp}`); await page.getByRole("combobox",{name:"Course",exact:true}).selectOption(courseId); await page.getByLabel("Slug",{exact:true}).fill(`content-${stamp}`); await page.getByRole("combobox",{name:"Skill",exact:true}).selectOption(skillId); await page.getByRole("combobox",{name:"Permission status",exact:true}).selectOption("owned"); await page.getByRole("button",{name:"Create draft"}).click();
      await expect(page).toHaveURL(/\/teacher\/exercises\/[a-f0-9-]+/); await expect(page.getByRole("heading",{name:`Content test ${stamp}`,exact:true})).toBeVisible();
      await page.getByLabel("Correct transcript").fill("This is an original test sentence."); await page.getByRole("button",{name:"Add item",exact:true}).click(); await expect(page.getByRole("status")).toContainText("Item saved",{timeout:30000}); await expect(page.getByText("Needs audio",{exact:true})).toBeVisible();
      await page.getByRole("button",{name:"Validate & publish"}).click(); await expect(page.getByRole("main").getByRole("alert")).toContainText("Attach ready audio",{timeout:30000});
      const found=await db.from("exercises").select("id, is_published").eq("slug",`content-${stamp}`).single(); expect(found.error).toBeNull(); expect(found.data?.is_published).toBe(false);
      const env=getPublicEnv(); const anon=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY); const anonRes=await anon.from("exercises").select("id").eq("id",found.data!.id); expect(anonRes.error).not.toBeNull(); expect(anonRes.data).toBeNull();
      await page.reload(); await expect(page.getByLabel("Correct transcript").first()).toHaveValue("This is an original test sentence.");
      if(process.env.E2E_DICTATION === "1") {
        const seedKey="courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav";
        const seed=await db.from("media_assets").select("duration_ms").eq("object_key",seedKey).eq("upload_state","ready").single();
        if(seed.error || !seed.data?.duration_ms)throw seed.error ?? new Error("Run pnpm seed:content for live publication coverage");
        objectKey=`courses/b1-preliminary/LISTENING/e2e-content-${stamp}/audio/${randomUUID()}.wav`;
        const asset=await db.from("media_assets").insert({object_key:objectKey,created_by:userId,mime_type:"audio/wav",upload_state:"pending"}).select("id").single(); if(asset.error)throw asset.error; assetId=asset.data.id;
        const bucket=getR2BucketName(); await getR2Client().send(new CopyObjectCommand({Bucket:bucket,Key:objectKey,CopySource:`${bucket}/${seedKey}`}));
        const ready=await db.from("media_assets").update({upload_state:"ready",duration_ms:seed.data.duration_ms}).eq("id",assetId); if(ready.error)throw ready.error;
        const item=await db.from("exercise_items").select("id").eq("exercise_id",found.data!.id).single(); if(item.error)throw item.error;
        await page.goto("/teacher/audio"); await page.getByTestId("attach-asset").fill(assetId); await page.getByTestId("attach-item").selectOption(item.data.id); await page.getByLabel("Start (ms)").fill("0"); await page.getByLabel("End (ms)").fill("1000"); await page.getByTestId("attach-submit").click(); await expect(page.getByTestId("attach-status")).toContainText("attached",{timeout:30000});
        await page.goto(`/teacher/exercises/${found.data!.id}`); await page.getByRole("button",{name:"Validate & publish"}).click(); await expect(page.getByRole("status")).toContainText("Published.",{timeout:30000});
        await page.getByRole("checkbox", { name: /permission to share these transcripts/i }).check();
        await page.getByRole("button", { name: "Publish study transcript" }).click();
        await expect(page.getByText("Study transcript published.", { exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Pause study preview" }).click();
        await expect(page.getByText("Study preview paused.", { exact: true })).toBeVisible();
        const studentEmail=`e2e-content-student-${stamp}@example.com`; const student=await db.auth.admin.createUser({email:studentEmail,password,email_confirm:true}); if(student.error || !student.data.user)throw student.error ?? new Error("No student"); studentId=student.data.user.id;
        await db.from("enrollments").insert({user_id:studentId,course_id:courseId,status:"active"});
        await page.getByRole("button",{name:"Sign out",exact:true}).click(); await expect(page).toHaveURL(/\/login$/); await page.getByLabel("Email").fill(studentEmail); await page.getByLabel("Password").fill(password); await page.getByRole("button",{name:"Sign in",exact:true}).click(); await expect(page).toHaveURL(/\/dashboard$/);
        await page.goto(`/learn/courses/content-${stamp}/CONTENT-${stamp}`); await expect(page.getByRole("heading",{name:`Content test ${stamp}`,exact:true})).toBeVisible();
        await page.goto(`/learn/exercises/${found.data!.id}`); await expect(page.getByRole("heading",{name:`Content test ${stamp}`,exact:true})).toBeVisible(); await expect(page.getByLabel("Your answer for item 1")).toBeVisible(); await expect(page.getByText("This is an original test sentence.",{exact:true})).toHaveCount(0);
      }
    } finally {
      await db.from("exercises").delete().eq("created_by",userId);
      if(objectKey)await deleteObject(objectKey);
      if(assetId)await db.from("media_assets").delete().eq("id",assetId);
      if(studentId)await db.auth.admin.deleteUser(studentId);
      if(courseId)await db.from("courses").delete().eq("id",courseId);
      if(skillId)await db.from("skills").delete().eq("id",skillId);
      await db.auth.admin.deleteUser(userId);
    }
  });
});
