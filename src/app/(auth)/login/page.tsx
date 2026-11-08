import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignInForm } from "@/app/(auth)/login/sign-in-form";
import Link from "next/link";

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="order-2 flex flex-col justify-between bg-primary px-8 py-10 text-primary-foreground lg:order-1 lg:px-16 lg:py-14">
        <Link href="/" className="text-lg font-semibold tracking-tight">English Learning</Link>
        <div className="max-w-lg py-14 lg:py-24">
          <p className="mb-6 text-sm font-medium uppercase tracking-widest opacity-75">Listen. Write. Improve.</p>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight lg:text-6xl">Build confidence,<br />one sentence<br />at a time.</h1>
          <p className="mt-7 max-w-sm text-base leading-relaxed opacity-85">Focused English practice, clear feedback, and a record of how far you’ve come.</p>
        </div>
        <p className="text-sm opacity-75">Your next step in English starts here.</p>
      </section>
      <section className="order-1 flex items-center justify-center px-6 py-14 lg:order-2 lg:px-16">
      <Card className="w-full max-w-md border-0 bg-transparent shadow-none">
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
          <Link href="/about" className="mt-6 inline-block text-sm font-medium underline underline-offset-4">About the platform</Link>
        </CardContent>
      </Card>
      </section>
    </main>
  );
}
