import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignInForm } from "@/app/(auth)/login/sign-in-form";
import { Brand } from "@/components/brand";
import { Icon } from "@/components/ui/icon";
import { getProfile } from "@/lib/auth/get-profile";
import { sanitizeReturnTo } from "@/lib/auth/workspace-home";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const resolvedSearch = await searchParams;
  const next = typeof resolvedSearch.next === "string" ? resolvedSearch.next : null;
  const profile = await getProfile();
  if (profile) {
    redirect(sanitizeReturnTo(next, profile.role));
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[.9fr_1.1fr]">
      <section className="login-story order-2 flex flex-col justify-between px-8 py-10 text-white lg:order-1 lg:px-12 lg:py-10 xl:px-16">
        <Link href="/" className="self-start"><Brand inverse /></Link>
        <div className="relative max-w-lg py-12 lg:py-16">
          <h1 className="text-4xl font-semibold leading-[1.15] tracking-tight xl:text-5xl">Build confidence,<br />one sentence<br /><span className="text-[#f5bace]">at a time.</span></h1>
          <p className="mt-7 max-w-sm text-base leading-relaxed text-white/85">Focused English practice, clear feedback, and a record of how far you’ve come.</p>
          <ol className="mt-10 grid grid-cols-3 gap-4 border-t border-white/20 pt-6" aria-label="Your practice journey">
            {([{ label: "Listen", icon: "headphones" }, { label: "Write", icon: "pen" }, { label: "Improve", icon: "history" }] as const).map(step => <li key={step.label}><Icon name={step.icon} className="mb-4 size-5 text-[#f5bace]" /><span className="text-sm font-medium">{step.label}</span></li>)}
          </ol>
        </div>
        <p className="relative text-sm text-white/75">Your next step in English starts here.</p>
      </section>
      <section className="order-1 flex flex-col items-center justify-center gap-9 bg-card px-5 py-10 sm:px-10 lg:order-2 lg:px-12">
      <Link href="/" className="lg:hidden"><Brand /></Link>
      <Card className="w-full max-w-sm bg-transparent p-0 ring-0">
        <CardHeader className="gap-3 pb-3">
          <CardTitle role="heading" aria-level={2} className="text-3xl font-bold tracking-tight">
            Sign in
          </CardTitle>
          <CardDescription>
            Sign in with the credentials your administrator gave you.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignInForm next={next} />
          <p className="mt-7 border-t pt-5 text-sm leading-6 text-muted-foreground">
            No account yet? Accounts are created by an administrator.
          </p>
          <Link href="/about" className="mt-6 inline-block text-sm font-medium underline underline-offset-4">About the platform</Link>
        </CardContent>
      </Card>
      </section>
    </main>
  );
}
