"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppNav({ teacher }: { teacher: boolean }) {
  const pathname = usePathname();
  const links = [
    { href: "/dashboard", label: "Overview" },
    { href: "/learn", label: "My learning" },
    { href: "/history", label: "Attempt history" },
    ...(teacher ? [{ href: "/teacher", label: "Teaching workspace" }, { href: "/teacher/audio", label: "Audio library" }] : []),
  ];
  return <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto lg:flex-col">
    {links.map(({ href, label }) => {
      const active = pathname === href || (href === "/learn" && pathname.startsWith("/learn/"));
      return <Link key={href} href={href} aria-current={active ? "page" : undefined}
        className={`shrink-0 whitespace-nowrap rounded-lg px-4 py-3 text-sm font-medium transition-colors ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>{label}</Link>;
    })}
  </nav>;
}
