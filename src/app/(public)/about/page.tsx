import Link from "next/link";

export default function AboutPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center bg-zinc-50 px-6 py-16 dark:bg-black">
      <main className="w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white p-10 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        <p className="text-sm font-medium uppercase tracking-wide text-zinc-500">
          Practice with purpose
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          English Learning Platform
        </h1>
        <p className="mt-4 text-lg leading-7 text-zinc-600 dark:text-zinc-400">
          A reusable platform for structured English practice. The first course
          is B1 Preliminary (PET), starting with listening dictation exercises.
        </p>
        <ul className="mt-6 list-disc space-y-1 pl-6 text-sm text-zinc-600 dark:text-zinc-400">
          <li>Browse your courses and choose a listening exercise.</li>
          <li>Listen, write what you hear, and get word-by-word feedback.</li>
          <li>Review your attempts and return for another practice session.</li>
        </ul>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Sign in
          </Link>
        </div>
      </main>
    </div>
  );
}
