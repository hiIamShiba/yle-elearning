"use client";

import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { PendingLink } from "@/components/pending-link";

export function RetryDictationLink({ href, className, children }: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <PendingLink href={href} className={className} pending={pending} onNavigate={event => {
    event.preventDefault();
    startTransition(() => router.push(`${href}?retry=${crypto.randomUUID()}`));
  }}>{children}</PendingLink>;
}
