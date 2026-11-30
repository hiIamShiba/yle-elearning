"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";

export function PendingLink({
  children,
  className,
  pendingLabel = "Opening page…",
  pending = false,
  ...props
}: ComponentProps<typeof Link> & { pendingLabel?: string; pending?: boolean }) {
  return (
    <Link {...props} className={className ? `relative ${className}` : "relative"}>
      {children}
      <PendingStatus active={pending} label={pendingLabel} />
    </Link>
  );
}

function PendingStatus({ active, label }: { active: boolean; label: string }) {
  const { pending } = useLinkStatus();
  const isPending = active || pending;

  return (
    <>
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {isPending && <span role="status" aria-label={label}>{label}</span>}
      </span>
      {isPending && (
        <span
          aria-hidden="true"
          data-navigation-pending="true"
          className="pointer-events-none absolute -end-1 -top-1 size-4 rounded-full border-[3px] border-muted border-t-primary bg-background ring-1 ring-background motion-safe:animate-spin"
        />
      )}
    </>
  );
}
