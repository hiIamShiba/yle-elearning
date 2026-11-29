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
          {/* A navigation control should be an anchor, not a button. Composing `Link`
              through Base UI's `Button` renders an <a> while `useButton` still believes
              it owns a native <button>: it warns, and emits `type="button"` -- not a valid
              attribute on <a> -- onto the anchor. Setting `nativeButton={false}` silences
              the warning but stamps `role="button"` on a link, which hides link semantics
              from a screen reader and breaks open-in-new-tab. Styling the Link with the
              button's variants produces a plain anchor with none of that. */}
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
