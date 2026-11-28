import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { countCreatorlessAssets } from "../cleanup-media";

type MockDatabase = {
  media_assets: { id: string; created_by: string | null }[];
  exercise_media_links: { id: string; media_asset_id: string }[];
  media_segments: { id: string; media_asset_id: string }[];
  exercise_items: { id: string; media_segment_id: string | null }[];
};

function createMockSupabase(db: MockDatabase): SupabaseClient {
  return {
    from(table: keyof MockDatabase) {
      let rows: Record<string, unknown>[] = [...(db[table] ?? [])];

      const builder = {
        select() {
          return builder;
        },
        is(column: string, value: unknown) {
          rows = rows.filter((row) => row[column] === value);
          return builder;
        },
        in(column: string, values: unknown[]) {
          const allowed = new Set(values);
          rows = rows.filter((row) => allowed.has(row[column]));
          return Promise.resolve({ data: rows, error: null });
        },
        then<TResult1 = { data: Record<string, unknown>[]; error: null }>(
          onfulfilled?:
            | ((value: { data: Record<string, unknown>[]; error: null }) => TResult1 | PromiseLike<TResult1>)
            | null,
        ) {
          return Promise.resolve({ data: rows, error: null }).then(onfulfilled);
        },
      };

      return builder;
    },
  } as unknown as SupabaseClient;
}

describe("countCreatorlessAssets", () => {
  it("returns zero counts when there are no creator-less assets", async () => {
    const supabase = createMockSupabase({
      media_assets: [{ id: "asset-owned", created_by: "teacher-1" }],
      exercise_media_links: [],
      media_segments: [],
      exercise_items: [],
    });

    await expect(countCreatorlessAssets(supabase)).resolves.toEqual({
      unreferenced: 0,
      referenced: 0,
    });
  });

  it("counts creator-less assets referenced by media_segments and exercise_items as referenced", async () => {
    const supabase = createMockSupabase({
      media_assets: [{ id: "seed-asset", created_by: null }],
      exercise_media_links: [],
      media_segments: [{ id: "seg-1", media_asset_id: "seed-asset" }],
      exercise_items: [{ id: "item-1", media_segment_id: "seg-1" }],
    });

    await expect(countCreatorlessAssets(supabase)).resolves.toEqual({
      unreferenced: 0,
      referenced: 1,
    });
  });

  it("counts creator-less assets referenced by exercise_media_links as referenced", async () => {
    const supabase = createMockSupabase({
      media_assets: [{ id: "linked-asset", created_by: null }],
      exercise_media_links: [{ id: "link-1", media_asset_id: "linked-asset" }],
      media_segments: [],
      exercise_items: [],
    });

    await expect(countCreatorlessAssets(supabase)).resolves.toEqual({
      unreferenced: 0,
      referenced: 1,
    });
  });

  it("counts unreferenced segments and bare creator-less assets as unreferenced orphans", async () => {
    const supabase = createMockSupabase({
      media_assets: [
        { id: "dangling-seg-asset", created_by: null },
        { id: "bare-asset", created_by: null },
      ],
      exercise_media_links: [],
      media_segments: [{ id: "dangling-seg", media_asset_id: "dangling-seg-asset" }],
      exercise_items: [],
    });

    await expect(countCreatorlessAssets(supabase)).resolves.toEqual({
      unreferenced: 2,
      referenced: 0,
    });
  });

  it("separates referenced seed assets from unreferenced creator-less orphans in mixed data", async () => {
    const supabase = createMockSupabase({
      media_assets: [
        { id: "seed-dictation", created_by: null },
        { id: "seed-listening", created_by: null },
        { id: "orphan-asset", created_by: null },
        { id: "teacher-asset", created_by: "teacher-1" },
      ],
      exercise_media_links: [{ id: "link-2", media_asset_id: "seed-listening" }],
      media_segments: [
        { id: "seg-a", media_asset_id: "seed-dictation" },
        { id: "seg-b", media_asset_id: "seed-dictation" },
        { id: "seg-orphan", media_asset_id: "orphan-asset" },
      ],
      exercise_items: [{ id: "item-a", media_segment_id: "seg-a" }],
    });

    await expect(countCreatorlessAssets(supabase)).resolves.toEqual({
      unreferenced: 1,
      referenced: 2,
    });
  });
});
