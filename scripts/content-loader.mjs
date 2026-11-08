import { registerHooks } from "node:module";

// Native Node does not understand the application tsconfig alias. Keep this operator-only
// resolver limited to the existing src alias and .ts modules; it never loads JSX or secrets.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url);
      const root = new URL("../src/", import.meta.url).href;
      if (!url.href.startsWith(root)) throw new Error("Content import alias escaped src");
      return nextResolve(url.href, context);
    }
    return nextResolve(specifier, context);
  },
});
