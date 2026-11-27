import Image from "next/image";

/** The supplied academy artwork is kept intact, including its wordmark. */
export function Brand({ inverse = false }: { inverse?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Image
        src="/logo.jpg"
        alt="Y.L.E Foreign Language Skill Academy"
        width={64}
        height={64}
        className="size-11 shrink-0 rounded-xl"
      />
      <span className="min-w-0">
        <span className={`block text-base font-bold tracking-tight ${inverse ? "text-white" : "text-foreground"}`}>English Learning</span>
        <span className={`mt-0.5 block text-[10px] font-medium ${inverse ? "text-white/75" : "text-muted-foreground"}`}>Y.L.E Skill Academy</span>
      </span>
    </span>
  );
}
