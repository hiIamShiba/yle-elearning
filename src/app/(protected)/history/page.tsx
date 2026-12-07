import { redirect } from "next/navigation";
import { z } from "zod";
import { PendingLink } from "@/components/pending-link";
import { AttemptList, PageHeading } from "@/features/learning/components";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const pageSize = 30;
const pageNumber = z.coerce.number().int().min(1).max(Math.floor(Number.MAX_SAFE_INTEGER / pageSize));

export default async function HistoryPage({ searchParams }: PageProps<"/history">) {
  const user = await requireAuth();
  const rawPage = (await searchParams).page ?? "1";
  const parsed = pageNumber.safeParse(rawPage);
  if (!parsed.success || typeof rawPage !== "string") redirect("/history");
  const page = parsed.data;
  const start = (page - 1) * pageSize;
  const db = await getSupabaseServerClient();
  const { data, error } = await db.from("attempts")
    .select("id, exercise_id, started_at, submitted_at, score, max_score, is_completed, metadata")
    .eq("user_id", user.id)
    .order("started_at", { ascending: false }).order("id")
    .range(start, start + pageSize);
  if (page > 1 && (error?.code === "PGRST103" || (data && !data.length))) redirect("/history");
  if (error || !data) throw new Error("Your saved attempts could not be loaded.");
  const attempts = data.slice(0, pageSize);
  const ids = [...new Set(attempts.map(attempt => attempt.exercise_id))];
  // Titles remain available for owned attempts even after enrollment or publication ends.
  const titles = ids.length
    ? await getSupabaseAdminClient().from("exercises").select("id, title").in("id", ids)
    : { data: [], error: null };
  if (titles.error) throw new Error("Your exercise titles could not be loaded.");
  return (
    <>
      <PageHeading eyebrow="Keep moving forward" title="Attempt history">
        <p>Every practice session, saved in one place. Review a result or give an exercise another try.</p>
      </PageHeading>
      <AttemptList attempts={attempts} exercises={titles.data ?? []} />
      {(page > 1 || data.length > pageSize) && (
        <nav className="mt-5 flex gap-5 text-sm text-primary underline" aria-label="History pages">
          {page > 1 && <PendingLink href={page === 2 ? "/history" : `/history?page=${page - 1}`}>Newer attempts</PendingLink>}
          {data.length > pageSize && <PendingLink href={`/history?page=${page + 1}`}>Older attempts</PendingLink>}
        </nav>
      )}
    </>
  );
}
