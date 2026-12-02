"use client";

import { PendingLink as Link } from "@/components/pending-link";
import { usePathname, useSearchParams } from "next/navigation";
import { lazy, Suspense, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/ui/icon";
import type { Role } from "@/types/common";

const ReportCount = lazy(() =>
  import("@/features/reports/report-count").then((mod) => ({ default: mod.ReportCount })),
);

export function AppNav({ role, userId }: { role: Role; userId: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const currentUrl = search ? `${pathname}?${search}` : pathname;
  const [prevUrl, setPrevUrl] = useState(currentUrl);
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  if (prevUrl !== currentUrl) {
    setPrevUrl(currentUrl);
    setMobileOpen(false);
  }

  const sections: { label: string; links: { href: string; label: string; icon: IconName }[] }[] =
    role === "student"
      ? [
          {
            label: "Learning",
            links: [
              { href: "/dashboard", label: "Overview", icon: "overview" },
              { href: "/learn", label: "My learning", icon: "book" },
              { href: "/history", label: "Attempt history", icon: "history" },
            ],
          },
        ]
      : [
          ...(role === "admin"
            ? [
                {
                  label: "Administration",
                  links: [
                    { href: "/admin", label: "Admin overview", icon: "overview" as const },
                    { href: "/admin/courses", label: "Courses & rosters", icon: "library" as const },
                    { href: "/admin/reports", label: "Exercise reports", icon: "history" as const },
                  ],
                },
              ]
            : []),
          {
            label: "Teaching",
            links: [
              { href: "/teacher", label: "Teaching workspace", icon: "teaching" as const },
              { href: "/teacher/groups", label: "Class groups", icon: "users" as const },
              { href: "/teacher/results", label: "Student results", icon: "check" as const },
              ...(role === "teacher"
                ? [{ href: "/teacher/reports", label: "Reports inbox", icon: "history" as const }]
                : []),
              { href: "/teacher/courses", label: "Courses & skills", icon: "library" as const },
              { href: "/teacher/audio", label: "Audio library", icon: "audio" as const },
              { href: "/teacher/import", label: "Import JSON", icon: "upload" as const },
            ],
          },
        ];

  const allLinks = sections.flatMap((section) => section.links);
  const current = allLinks
    .filter((link) => pathname === link.href || pathname.startsWith(`${link.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav
      aria-label="Main navigation"
      className="workspace-nav"
      data-open={mobileOpen}
      onKeyDown={(event) => {
        if (event.key === "Escape" && mobileOpen) {
          setMobileOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <button
        ref={toggle}
        type="button"
        aria-label="Navigation menu"
        aria-expanded={mobileOpen}
        aria-controls="workspace-links"
        onClick={() => setMobileOpen(!mobileOpen)}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg bg-muted px-3 text-sm font-medium lg:hidden"
      >
        <Icon name="menu" className="size-[18px] text-primary" />
        <span>{allLinks.find((link) => link.href === current)?.label ?? "Navigation"}</span>
        <Icon
          name="chevron"
          className={`ml-auto size-4 transition-transform ${mobileOpen ? "rotate-90" : ""}`}
        />
      </button>
      <div id="workspace-links" className="workspace-nav-links">
        {sections.map((section) => (
          <div key={section.label} className="nav-section">
            <p className="mb-3 px-3 text-xs font-medium text-muted-foreground">{section.label}</p>
            <div className="flex flex-col gap-1">
              {section.links.map(({ href, label, icon }) => (
                <Link
                  key={href}
                  href={href}
                  aria-current={current === href ? "page" : undefined}
                  onClick={() => {
                    if (mobileOpen && currentUrl === href) {
                      setMobileOpen(false);
                      toggle.current?.focus();
                    }
                  }}
                  className={`nav-link ${current === href ? "nav-link-active" : ""}`}
                >
                  <Icon name={icon} className="size-[18px]" />
                  {label}
                  {role === "teacher" && href === "/teacher/reports" && (
                    <Suspense fallback={null}>
                      <ReportCount key={userId} recipientId={userId} />
                    </Suspense>
                  )}
                </Link>
              ))}
            </div>
          </div>
        ))}
        <Link
          href="/about"
          className="mt-5 inline-flex min-h-11 items-center px-3 text-sm text-muted-foreground underline underline-offset-4 lg:hidden"
        >
          About the platform
        </Link>
      </div>
    </nav>
  );
}

export function WorkspaceLocation() {
  const pathname = usePathname();
  const section = pathname.startsWith("/admin/courses")
    ? "Courses & rosters"
    : pathname.startsWith("/admin/reports")
      ? "Exercise reports"
      : pathname.startsWith("/admin")
        ? "Admin workspace"
        : pathname.startsWith("/teacher/results")
          ? "Student results"
          : pathname.startsWith("/teacher/reports")
            ? "Reports inbox"
            : pathname.startsWith("/teacher")
              ? "Teaching workspace"
              : pathname.startsWith("/history")
                ? "Attempt history"
                : pathname.startsWith("/learn")
                  ? "My learning"
                  : pathname.startsWith("/assignments")
                    ? "Class assignments"
                    : "Overview";

  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      <span className="hidden text-muted-foreground sm:inline">Workspace</span>
      <Icon name="chevron" className="hidden size-3 text-muted-foreground sm:block" />
      <span className="truncate font-medium">{section}</span>
    </div>
  );
}
