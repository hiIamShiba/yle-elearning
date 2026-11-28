import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getProfile } from "@/lib/auth/get-profile";
import { getRoleHome } from "@/lib/auth/workspace-home";

export default async function ForbiddenPage() {
  const profile = await getProfile();
  const homeHref = profile ? getRoleHome(profile.role) : "/login";

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle role="heading" aria-level={1}>
            Not available for your account
          </CardTitle>
          <CardDescription>
            Your role does not include this area. If you think that is wrong, ask an
            administrator to check your role.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={homeHref}
            className={buttonVariants({ variant: "outline", className: "w-full" })}
          >
            Back to home
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
