import { cn } from "cn";

/**
 * The native `<select>` the two audio forms use, styled to match `components/ui/input.tsx`.
 *
 * A native element rather than a custom widget on purpose. A combobox needs an extra dependency or a
 * hand-rolled popover with its own focus management, keyboard handling and ARIA wiring, and all of it
 * would be untested by this phase; the browser's own dropdown is keyboard-navigable and screen-reader
 * labelled for free. The trade is the styling, which is why this component exists: the class list
 * below is copied from `input.tsx` so a dropdown and a text input on the same screen look like the
 * same control. Duplicated by necessity -- `Input` owns its classes inside a component that cannot
 * render an element other than an `<input>`, and extracting the string into `components/ui/` is a
 * change to a file shared by every form in the application, which is not this task's to make.
 *
 * So that nobody "fixes" this back into the shadcn registry version: `pnpm dlx shadcn add select` is
 * the project's normal route for a missing component and was rejected deliberately, because it writes
 * to `globals.css` and may touch `package.json`. Adopting it would pull two application-wide files
 * into a task whose subject is one teacher page. When shadcn gains a select, delete this file in favour
 * of it rather than reconciling the two -- the four call sites are then the only thing to change.
 *
 * The class list is `Input`'s with the `file:` and `placeholder:` variant groups removed, and nothing
 * else. Both are inert on a `<select>` -- there is no `::placeholder` and no file button -- so
 * keeping them would be noise, while dropping `md:text-sm`, `dark:bg-input/30` or the
 * `focus-visible:` ring would make the dropdown visibly disagree with the text inputs beside it in
 * dark mode and would remove its focus indicator entirely. `aria-invalid:` is kept even though nothing
 * sets it here, because it is the one group a select genuinely shares with a text input.
 */
const SELECT_CLASS =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40";

export function SelectField({
  className,
  ...props
}: React.ComponentProps<"select">) {
  return <select className={cn(SELECT_CLASS, className)} {...props} />;
}
