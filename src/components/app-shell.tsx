import Link from "next/link";
import { AppNav, WorkspaceLocation } from "@/components/app-nav";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ReportCount } from "@/features/reports/report-count";
import { signOut } from "@/lib/auth/actions";
import { getProfile } from "@/lib/auth/get-profile";
import { requireAuth } from "@/lib/auth/require-auth";
import { getRoleHome } from "@/lib/auth/workspace-home";

export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await requireAuth();
  const profile = await getProfile();
  const role =
    profile?.role === "admin" || profile?.role === "teacher" ? profile.role : "student";
  const homeHref = getRoleHome(role);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-background focus:p-4"
      >
        Skip to content
      </a>
      <aside className="workspace-sidebar">
        <div className="mb-4 flex items-center justify-between gap-3 lg:mb-12">
          <Link href={homeHref} className="min-w-0">
            <Brand />
          </Link>
          <form action={signOut} className="lg:hidden">
            <Button type="submit" variant="ghost" size="sm" className="min-h-11">
              Sign out
            </Button>
          </form>
        </div>
        <AppNav
          role={role}
          reportsBadge={role === "teacher" ? <ReportCount key={user.id} recipientId={user.id} /> : null}
        />
        <div className="mt-auto hidden border-t pt-5 lg:block">
          <div className="flex items-center gap-3">
            <span
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-primary"
              aria-hidden="true"
            >
              {(profile?.display_name || user.email || "Y").slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {profile?.display_name || "Your account"}
              </p>
              <p className="text-xs capitalize text-muted-foreground">
                {profile?.role ?? "Learner"}
              </p>
            </div>
          </div>
          <p className="mt-3 truncate text-xs text-muted-foreground" title={user.email}>
            {user.email}
          </p>
          <form action={signOut} className="mt-3">
            <Button type="submit" variant="ghost" className="w-full justify-start gap-3">
              <Icon name="logout" className="size-4" />
              Sign out
            </Button>
          </form>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="hidden min-h-16 items-center justify-between gap-4 border-b bg-card px-10 lg:flex">
          <WorkspaceLocation />
          <div className="flex items-center gap-6">
            <p className="hidden text-xs text-muted-foreground xl:block">
              A little practice. Lasting progress.
            </p>
            <Link
              href="/about"
              className="text-sm text-muted-foreground hover:text-primary hover:underline"
            >
              About
            </Link>
          </div>
        </header>
        <main
          id="main-content"
          className="workspace-content mx-auto max-w-[1440px] px-5 py-7 sm:px-8 lg:px-10 lg:py-10"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
