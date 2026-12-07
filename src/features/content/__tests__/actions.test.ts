import { beforeEach, describe, expect, it, vi } from "vitest";
const role = vi.hoisted(() => vi.fn());
const admin = vi.hoisted(() => vi.fn());
const editor = vi.hoisted(() => vi.fn());
vi.mock("@/features/content/queries", () => ({exerciseEditor: editor, managedExercise: vi.fn()}));
vi.mock("@/lib/auth/require-role", () => ({requireRole: role}));
vi.mock("@/lib/supabase/admin", () => ({getSupabaseAdminClient: admin}));
vi.mock("next/cache", () => ({revalidatePath: vi.fn()}));
import { importContent, saveCourse, saveExercise, saveItem, setPublication, setStudyPublication } from "@/features/content/actions";
describe("content action authorization", () => {
  beforeEach(() => { vi.clearAllMocks(); role.mockRejectedValue(new Error("denied")); });
  it("denies saveCourse unless admin before accessing the privileged client", async () => {
    await expect(saveCourse({}, new FormData())).rejects.toThrow("denied");
    expect(role).toHaveBeenCalledWith("admin");
    expect(admin).not.toHaveBeenCalled();
  });
  for (const [name, action] of Object.entries({saveExercise,saveItem,setPublication,setStudyPublication,importContent})) {
    it(`denies ${name} before accessing the privileged client`, async () => { await expect(action({},new FormData())).rejects.toThrow("denied"); expect(role).toHaveBeenCalledWith("teacher","admin"); expect(admin).not.toHaveBeenCalled(); });
  }
  it("rethrows Next.js notFound errors from setStudyPublication", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    role.mockResolvedValue({ id, role: "teacher" });
    editor.mockRejectedValue(Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" }));
    const form = new FormData();
    for (const [key, value] of Object.entries({ id, revision: "1", intent: "pause" })) form.set(key, value);
    await expect(setStudyPublication({}, form)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });
});

describe("existing item grading settings", () => {
  it("preserves imported case and punctuation settings when only a prompt changes", async () => {
    const config = {mode:"word_accuracy",ignoreCase:false,ignorePunctuation:false};
    const id="11111111-1111-4111-8111-111111111111";
    const upsert=vi.fn().mockResolvedValue({error:null});
    const query={update:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),single:vi.fn().mockResolvedValue({data:{id},error:null})};
    const db={from:vi.fn((table:string)=>table === "answer_keys" ? {upsert} : query)};
    role.mockResolvedValue({id,role:"teacher"});
    editor.mockResolvedValue({db,exercise:{is_published:false},items:[{id,transcript:"Hello.",scoringConfig:config}]});
    const form=new FormData(); for(const [key,value] of Object.entries({exerciseId:id,id,position:"1",prompt:"A new prompt",transcript:"Hello."})) form.set(key,value);
    expect(await saveItem({},form)).toEqual({success:"Item saved. Attach audio before publishing."});
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({scoring_config:config}),{onConflict:"exercise_item_id"});
  });
});
