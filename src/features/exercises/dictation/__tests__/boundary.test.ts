import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const src = join(root, "src");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : walk(join(dir, entry.name));
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [join(dir, entry.name)] : [];
  });
}

function parse(file: string, text: string) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function directive(source: ts.SourceFile, value: string): boolean {
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === value) return true;
  }
  return false;
}

function runtimeImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return true;
  if (clause.isTypeOnly) return false;
  if (clause.name || !clause.namedBindings || ts.isNamespaceImport(clause.namedBindings)) return true;
  return clause.namedBindings.elements.some((element) => !element.isTypeOnly);
}

function modulePath(from: string, specifier: string, isFile: (path: string) => boolean): string | undefined {
  const base = specifier.startsWith("@/") ? join(src, specifier.slice(2))
    : specifier.startsWith(".") ? resolve(dirname(from), specifier) : undefined;
  if (!base) return undefined;
  const substitutions: Record<string, string[]> = {
    ".js": [".ts", ".tsx", ".js", ".jsx"],
    ".jsx": [".tsx", ".jsx"],
    ".mjs": [".mts", ".mjs"],
    ".cjs": [".cts", ".cjs"],
  };
  const extension = Object.keys(substitutions).find((ext) => base.endsWith(ext));
  if (extension) {
    const stem = base.slice(0, -extension.length);
    return substitutions[extension].map((ext) => stem + ext).find(isFile);
  }
  return [base, ...[".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"].map((ext) => base + ext),
    ...["index.ts", "index.tsx", "index.js", "index.jsx", "index.mts", "index.cts", "index.mjs", "index.cjs"].map((name) => join(base, name))].find(isFile);
}

type Finding = { file: string; kind: "answer_keys" | "scoring" | "admin" | "storage" };

// Static source graph, not a bundler or information-flow analysis. It follows literal local
// imports/exports/require/import(), including ordinary helpers, but cannot resolve computed paths,
// aliases of browser storage, third-party internals, or values passed to other persistence APIs.
// A module-level "use server" is a Next action reference boundary, not client-bundled code.
function inspect(entries: string[], read: (path: string) => string, isFile: (path: string) => boolean): Finding[] {
  const findings: Finding[] = [];
  const visited = new Set<string>();
  function visit(file: string, entry = false) {
    if (visited.has(file)) return;
    visited.add(file);
    const source = parse(file, read(file));
    if (!entry && directive(source, "use server")) return;
    const normalized = file.split(String.fromCharCode(92)).join("/");
    if (/\/dictation\/(scoring|normalization)(\.[cm]?[jt]sx?|\/index\.[cm]?[jt]sx?)$/.test(normalized)) findings.push({ file, kind: "scoring" });
    if (/\/lib\/supabase\/admin(\.[cm]?[jt]sx?|\/index\.[cm]?[jt]sx?)$/.test(normalized)) findings.push({ file, kind: "admin" });
    function edge(specifier: string) {
      const target = modulePath(file, specifier, isFile);
      if (target) visit(target);
    }
    function scan(node: ts.Node) {
      if (ts.isImportDeclaration(node)) {
        if (runtimeImport(node) && ts.isStringLiteral(node.moduleSpecifier)) edge(node.moduleSpecifier.text);
        return;
      }
      if (ts.isExportDeclaration(node)) {
        const allTypes = node.isTypeOnly || (node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.length > 0 && node.exportClause.elements.every((e) => e.isTypeOnly));
        if (!allTypes && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) edge(node.moduleSpecifier.text);
        return;
      }
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require")) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) edge(node.arguments[0].text);
      if (ts.isStringLiteralLike(node) && node.text === "answer_keys") findings.push({ file, kind: "answer_keys" });
      // Reject all direct storage references, not just writes; this also catches computed writes.
      if (
        (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
        (node.text === "localStorage" || node.text === "sessionStorage") &&
        !(
          node.text === "sessionStorage" &&
          file === join(src, "features", "exercises", "dictation", "submission-receipt.ts")
        ) &&
        !(
          node.text === "localStorage" &&
          file === join(src, "features", "exercises", "listening", "local-recovery.ts")
        )
      ) {
        findings.push({ file, kind: "storage" });
      }
      ts.forEachChild(node, scan);
    }
    scan(source);
  }
  entries.forEach((file) => visit(file, true));
  return findings;
}

const files = walk(join(src, "features"));
const clients = files.filter((file) => directive(parse(file, readFileSync(file, "utf8")), "use client"));
const isFileOnDisk = (file: string) => statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
const findings = inspect(clients, (file) => readFileSync(file, "utf8"), isFileOnDisk);

describe("dictation client boundary", () => {
  it("finds client modules", () => expect(clients.length).toBeGreaterThan(0));
  for (const kind of ["answer_keys", "scoring", "admin", "storage"] as const) {
    it(`keeps ${kind} out of the client runtime graph`, () => {
      expect(findings.filter((finding) => finding.kind === kind).map((finding) => relative(root, finding.file))).toEqual([]);
    });
  }
});

describe("boundary graph semantics", () => {
  function fixture(sources: Record<string, string>) {
    const mapped = new Map(Object.entries(sources).map(([name, text]) => [join(src, name), text]));
    return inspect([join(src, "entry.tsx")], (file) => {
      const content = mapped.get(file);
      if (content === undefined) throw new Error(`Not a file: ${file}`);
      return content;
    }, (file) => mapped.has(file));
  }
  it("follows a safe directory index without reading the directory", () => {
    expect(isFileOnDisk(join(src, "features", "exercises", "dictation"))).toBe(false);
    expect(fixture({
      "entry.tsx": `"use client"; import { x } from "./helper";`,
      "helper/index.ts": `export const x = 1;`,
    })).toEqual([]);
  });
  it("follows a directory index re-export to scoring", () => {
    expect(fixture({
      "entry.tsx": `"use client"; import { x } from "./helper";`,
      "helper/index.ts": `export { x } from "../features/exercises/dictation/scoring";`,
      "features/exercises/dictation/scoring.ts": `export const x = 1;`,
    }).map((finding) => finding.kind)).toEqual(["scoring"]);
  });
  it.each([
    ["scoring.js", "scoring.ts"],
    ["scoring.jsx", "scoring.tsx"],
    ["scoring.mjs", "scoring.mts"],
    ["scoring.cjs", "scoring.cts"],
  ])("follows %s to %s", (specifier, file) => {
    expect(fixture({
      "entry.tsx": `"use client"; import "./features/exercises/dictation/${specifier}";`,
      [`features/exercises/dictation/${file}`]: `export const x = 1;`,
    }).map((f) => f.kind)).toEqual(["scoring"]);
  });
  it("follows literal dynamic imports and require, but not type-only re-exports", () => {
    expect(fixture({
      "entry.tsx": `"use client"; import("./features/exercises/dictation/scoring"); require("./lib/supabase/admin"); export type { T } from "./features/exercises/dictation/normalization";`,
      "features/exercises/dictation/scoring.ts": `export const x = 1;`,
      "lib/supabase/admin.ts": `export const x = 1;`,
      "features/exercises/dictation/normalization.ts": `export type T = string;`,
    }).map((f) => f.kind)).toEqual(["scoring", "admin"]);
  });
  it("allows type-only imports, safe helpers and comments", () => {
    expect(fixture({
      "entry.tsx": `"use client"; import type { T } from "./features/exercises/dictation/scoring"; import { type U } from "./lib/supabase/admin"; import { x } from "./helper"; // answer_keys localStorage`,
      "helper.ts": `export const x = 1;`,
      "features/exercises/dictation/scoring.ts": `export type T = string;`,
      "lib/supabase/admin.ts": `export type U = string;`,
    })).toEqual([]);
  });
  it("follows runtime helpers and ignores type-only imports and comments", () => {
    expect(fixture({
      "entry.tsx": `"use client"; import type { T } from "./features/exercises/dictation/scoring"; import { x } from "./helper"; // localStorage`,
      "helper.ts": `export { x } from "./features/exercises/dictation/scoring";`,
      "features/exercises/dictation/scoring.ts": `export const x = 1;`,
    }).map((f) => f.kind)).toEqual(["scoring"]);
  });
  it("stops at a server action but detects direct runtime storage and answer-key access", () => {
    expect(fixture({
      "entry.tsx": `"use client"; import { action } from "./action"; window.sessionStorage.setItem("x", "y"); db.from("answer_keys");`,
      "action.ts": `"use server"; import { x } from "./lib/supabase/admin";`,
      "lib/supabase/admin.ts": `export const x = 1;`,
    }).map((f) => f.kind)).toEqual(["storage", "answer_keys"]);
  });
  it("finds admin and normalization through a runtime helper", () => {
    expect(fixture({
      "entry.tsx": `"use client"; import "./helper";`,
      "helper.ts": `export * from "./lib/supabase/admin"; import "./features/exercises/dictation/normalization";`,
      "lib/supabase/admin.ts": `export const admin = 1;`,
      "features/exercises/dictation/normalization.ts": `export const normalize = 1;`,
    }).map((f) => f.kind)).toEqual(["admin", "scoring"]);
  });
});
