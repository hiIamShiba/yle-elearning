import { describe, expect, it } from "vitest";
import { canManageExercise, importSchema, itemSchema, publicationIssues } from "@/features/content/schemas";
const id = "11111111-1111-4111-8111-111111111111";
const lesson = {courseSlug:"b1-preliminary", skillCode:"LISTENING", exerciseType:"dictation", slug:"test-lesson", title:"A lesson", instructions:"Listen", source:{provider:"original", sourceUrl:null, permissionStatus:"owned"}, audio:{objectKey:"courses/b1/LISTENING/test/audio/a.mp3"}, items:[{position:1,startMs:0,endMs:1000,transcript:"An original sentence.",scoring:{mode:"word_accuracy",ignoreCase:true,ignorePunctuation:true}}]};
describe("content ownership", () => {
  it("allows the creating teacher and admin", () => { expect(canManageExercise("teacher",id,id)).toBe(true); expect(canManageExercise("admin","other",id)).toBe(true); });
  it("rejects other teachers, students and orphaned teacher content", () => { expect(canManageExercise("teacher","other",id)).toBe(false); expect(canManageExercise("student",id,id)).toBe(false); expect(canManageExercise("teacher",id,null)).toBe(false); });
});
describe("publish readiness", () => {
  it("requires permission, a transcript and audio", () => { const issues=publicationIssues({permissionStatus:"unknown",items:[{position:2,transcript:"",hasAudio:false}]}); expect(issues).toHaveLength(4); });
  it("accepts a ready permitted exercise", () => { expect(publicationIssues({permissionStatus:"licensed",items:[{position:1,transcript:"Hello.",hasAudio:true}]})).toEqual([]); });
  it("rejects empty exercises and reference-only permissions", () => { expect(publicationIssues({permissionStatus:"reference-only",items:[]})).toHaveLength(2); });
  it("rejects content beyond the grading engine limits", () => { expect(publicationIssues({permissionStatus:"owned",items:Array.from({length:201},(_,i)=>({position:i+1,transcript:"Hello",hasAudio:true}))})).toContain("An exercise can contain at most 200 items."); expect(itemSchema.safeParse({exerciseId:id,position:1,prompt:"",transcript:"x".repeat(5001)}).success).toBe(false); });
  it("rejects transcripts which normalize to no words or exceed LCS budget", () => { expect(itemSchema.safeParse({exerciseId:id,position:1,prompt:"",transcript:"!!!"}).success).toBe(false); expect(itemSchema.safeParse({exerciseId:id,position:1,prompt:"",transcript:"a ".repeat(901)}).success).toBe(false); });
});
describe("canonical import validation", () => {
  it("accepts the documented dictation structure", () => { expect(importSchema.safeParse(lesson).success).toBe(true); });
  it("rejects invalid timing and nonconsecutive positions", () => { expect(importSchema.safeParse({...lesson,items:[{...lesson.items[0],position:2,startMs:1000,endMs:1000}]}).success).toBe(false); });
  it("rejects traversals and empty key segments", () => { for(const objectKey of ["/private/a.mp3","a/../b.mp3","a//b.mp3","a\\b.mp3"]) expect(importSchema.safeParse({...lesson,audio:{objectKey}}).success).toBe(false); });
  it("requires provenance and supported scoring", () => { expect(importSchema.safeParse({...lesson,source:undefined}).success).toBe(false); expect(importSchema.safeParse({...lesson,items:[{...lesson.items[0],scoring:{mode:"other"}}]}).success).toBe(false); });
});
