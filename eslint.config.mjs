import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // A file that does not end in a newline produces a diff whose last line is
    // "old content / \ No newline at end of file" plus the whole line again, so the review of a
    // one-word fix shows two changed lines and tools that trim trailing whitespace (Prettier, most
    // editors on save) then turn that into a second, unrelated commit. Phase 02 hit this across
    // five tasks and 13 files, and every one of them passed `pnpm lint`: there was no `eol-last`
    // rule and no Prettier config, so the only thing standing between an edit and a missing final
    // newline was habit. The rule is the fix, because it is the one that fails the gate instead of
    // the one that has to be remembered.
    //
    // It cannot reach `src/app/favicon.ico`. ESLint only reads the files the configs above name --
    // JavaScript and TypeScript -- so a binary is never opened here, which is why that file needs no
    // exemption and must not be given one: appending a newline to an icon would corrupt it.
    rules: {
      "eol-last": "error",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
