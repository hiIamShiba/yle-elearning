"use client";
import { useActionState } from "react";
import { importContent } from "@/features/content/actions";
import { Button } from "@/components/ui/button";
export function ImportForm() {
  const [state, action, pending] = useActionState(importContent, {});
  return <form action={action} className="space-y-4">{state.error && <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">{state.error}</p>}<label className="block text-sm font-medium">Exercise JSON<textarea name="json" rows={18} required className="mt-3 w-full rounded-lg border bg-background p-4 font-mono text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-primary" placeholder={'{ "courseSlug": "b1-preliminary", ... }'}/></label><Button type="submit" disabled={pending} className="h-11 px-5">{pending ? "Importing…" : "Validate & import draft"}</Button></form>;
}
