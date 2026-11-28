import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Registration is closed. Accounts are provisioned by an administrator
 * through the service-role client, so the signup endpoint is disabled on the project
 * and there is no form here to submit.
 */
export default function SignupPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle role="heading" aria-level={1}>
            Accounts are created by an administrator
          </CardTitle>
          <CardDescription>
            Self-registration is closed for this platform.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Ask your administrator to create an account and enroll you in your courses. They will
            give you sign-in credentials or an onboarding link.
          </p>
          <p className="text-sm text-muted-foreground">
            If you already have credentials,{" "}
            <Link href="/login" className="underline">
              sign in here
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
