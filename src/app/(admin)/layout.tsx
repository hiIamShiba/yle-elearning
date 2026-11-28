import { requireRole } from "@/lib/auth/require-role";
import { AppShell } from "@/components/app-shell";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireRole("admin");
  return <AppShell>{children}</AppShell>;
}
