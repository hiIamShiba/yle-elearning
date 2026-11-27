"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

export function RetryDictationLink({ href, className, children }: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return <Link href={href} className={className} onNavigate={event => {
    event.preventDefault();
    router.push(`${href}?retry=${crypto.randomUUID()}`);
  }}>{children}</Link>;
}
