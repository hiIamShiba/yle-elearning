import Link from "next/link";
import { Brand } from "@/components/brand";
import { actionClass } from "@/features/learning/components";
import { Icon } from "@/components/ui/icon";
import { getProfile } from "@/lib/auth/get-profile";
import { getRoleHome } from "@/lib/auth/workspace-home";

export default async function AboutPage() {
  const profile = await getProfile();
  const home = getRoleHome(profile?.role);
  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <header className="border-b bg-card px-5 py-5 sm:px-10"><div className="mx-auto max-w-6xl"><Link href={home} className="inline-block"><Brand /></Link></div></header>
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-5 py-12 sm:px-10 lg:grid-cols-[1.1fr_1fr] lg:gap-20 lg:py-20">
        <div><h1 className="text-4xl font-semibold leading-tight tracking-tight text-balance text-foreground sm:text-5xl">
          English Learning Platform
        </h1>
        <p className="mt-5 text-lg leading-8 text-muted-foreground">
          A reusable platform for structured English practice. The first course
          is B1 Preliminary (PET), starting with listening dictation exercises.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href={home}
            className={actionClass}
          >
            {home === "/login" ? "Sign in" : "Back to workspace"}<Icon name="arrow" className="ml-3 size-4" />
          </Link>
        </div></div>
        <section className="rounded-2xl bg-primary p-7 text-primary-foreground sm:p-10"><h2 className="text-2xl font-semibold tracking-tight">Practice with purpose</h2><ul className="mt-8 divide-y divide-white/20">{[{icon: "book" as const, title: "Find your focus", text: "Browse your courses and choose a listening exercise."}, {icon: "headphones" as const, title: "Listen. Write. Improve.", text: "Listen, write what you hear, and get word-by-word feedback."}, {icon: "history" as const, title: "Keep moving forward", text: "Review your attempts and return for another practice session."}].map(item => <li key={item.title} className="flex gap-4 py-6 first:pt-0 last:pb-0"><Icon name={item.icon} className="mt-1 size-5 text-primary-foreground/75" /><div><h3 className="font-medium">{item.title}</h3><p className="mt-2 text-sm leading-6 text-primary-foreground/80">{item.text}</p></div></li>)}</ul></section>
      </main>
    </div>
  );
}
