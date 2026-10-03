import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignInForm } from "@/app/(auth)/login/sign-in-form";

export default function LoginPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle role="heading" aria-level={1}>
            Sign in
          </CardTitle>
          <CardDescription>
            Sign in with the credentials your teacher or administrator gave you.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignInForm />
          <p className="mt-4 text-sm text-muted-foreground">
            No account yet? Accounts are created by your teacher or administrator.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
