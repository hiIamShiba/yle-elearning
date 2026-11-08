import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return <main className="mx-auto flex min-h-[70dvh] max-w-xl flex-col justify-center px-6 py-16"><p className="text-sm font-medium text-primary">Page unavailable</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">Let’s get you back on track</h1><p className="mt-4 text-muted-foreground">This page may have moved, or this exercise may no longer be available for your account.</p><Link href="/dashboard" className={buttonVariants({ className: "mt-7 w-fit" })}>Back to dashboard</Link></main>;
}
