"use client";

import type { ReactNode } from "react";
import { clearAllLocalListeningRecovery } from "@/features/exercises/listening/local-recovery";
import { signOut } from "@/lib/auth/actions";

export function SignOutForm({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <form
      action={signOut}
      className={className}
      onSubmit={() => clearAllLocalListeningRecovery()}
    >
      {children}
    </form>
  );
}
