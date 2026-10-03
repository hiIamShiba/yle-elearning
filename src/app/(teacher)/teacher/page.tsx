import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireRole } from "@/lib/auth/require-role";

/**
 * Teacher-only route. A signed-out visitor is redirected to the login page; a
 * signed-in user without the role is redirected to /forbidden.
 */
export default async function TeacherPage() {
  const profile = await requireRole("teacher", "admin");

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle role="heading" aria-level={1}>
            Teacher area
          </CardTitle>
          <CardDescription>
            Content management arrives in Phase 04. This route exists to prove the role
            gate.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Signed in as <span data-testid="role">{profile.role}</span>.
          </p>
          <p className="mt-4 text-sm">
            <Link href="/dashboard" className="underline">
              Back to dashboard
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
