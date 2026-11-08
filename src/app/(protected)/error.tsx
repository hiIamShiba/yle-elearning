"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function WorkspaceError({ reset }: { reset: () => void }) {
  return <section role="alert" className="rounded-xl border bg-card p-8"><h1 className="text-2xl font-semibold">We couldn’t load this page</h1><p className="my-4 text-muted-foreground">Please try again. Your previously submitted attempts are saved.</p><div className="flex gap-4"><Button onClick={reset}>Try again</Button><Link className="self-center underline" href="/dashboard">Back to overview</Link></div></section>;
}
