"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export const reportsChanged = "exercise-reports-changed";

export function ReportCount({ recipientId }: { recipientId: string }) {
  const pathname = usePathname();
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const db = getSupabaseBrowserClient();
    let pending: AbortController | undefined;
    async function refresh() {
      if (document.visibilityState === "hidden") return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const result = await db.from("exercise_reports")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", recipientId)
        .in("status", ["open", "acknowledged"])
        .abortSignal(controller.signal);
      if (!controller.signal.aborted && !result.error) setCount(result.count);
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener(reportsChanged, refresh);
    return () => {
      pending?.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(reportsChanged, refresh);
    };
  }, [pathname, recipientId]);

  if (!count) return null;
  return (
    <span className="ml-auto rounded-full bg-primary px-2 text-xs font-semibold text-primary-foreground">
      {count}<span className="sr-only"> unresolved {count === 1 ? "report" : "reports"}</span>
    </span>
  );
}
