import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth/actions";
import { getProfile } from "@/lib/auth/get-profile";
import { requireAuth } from "@/lib/auth/require-auth";

export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await requireAuth();
  const profile = await getProfile();
  const teacher = profile?.role === "teacher" || profile?.role === "admin";
  return <div className="min-h-dvh lg:grid lg:grid-cols-[240px_1fr]">
    <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-background focus:p-4">Skip to content</a>
    <aside className="border-b bg-card p-5 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r lg:border-b-0 lg:p-6">
      <Link href="/dashboard" className="mb-4 flex items-center gap-3 text-lg font-semibold tracking-tight lg:mb-7"><span className="grid size-9 place-items-center rounded-lg bg-primary text-sm text-primary-foreground">EL</span>English Learning</Link>
      <p className="mb-3 hidden text-xs font-semibold tracking-widest text-muted-foreground uppercase lg:block">Your workspace</p>
      <AppNav teacher={teacher} />
      <div className="mt-3 flex items-center justify-between gap-4 border-t pt-3 lg:mt-auto lg:block lg:pt-5">
        <div className="min-w-0"><p className="truncate text-sm font-medium">{profile?.display_name || "Your account"}</p>
        <p className="mt-1 hidden truncate text-xs text-muted-foreground lg:block">{user.email}</p></div>
        <form action={signOut} className="lg:mt-3"><Button type="submit" variant="outline" className="w-full">Sign out</Button></form>
      </div>
    </aside>
    <div className="min-w-0">
      <header className="flex items-center justify-between border-b bg-card/70 px-6 py-4 lg:px-10"><p className="text-sm text-muted-foreground">A little practice. Lasting progress.</p><Link href="/about" className="text-sm font-medium hover:underline">About</Link></header>
      <main id="main-content" className="mx-auto max-w-7xl px-5 py-8 lg:px-10 lg:py-10">{children}</main>
    </div>
  </div>;
}
