import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import registry from "../registry.json";

// Registry items are built from the app's own files, so app code stays out of
// them only if every import is something the consumer installs too.
const root = resolve(import.meta.dir, "..");
const source = resolve(root, "../web/src");
const web = (await Bun.file(resolve(root, "../web/package.json")).json()) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};
const versions = { ...web.devDependencies, ...web.dependencies };
// Every React app has these; shadcn items don't list them.
const provided = new Set(["react", "react-dom"]);

type Item = (typeof registry.items)[number] & {
  registryDependencies?: string[];
};
const items = registry.items as Item[];
const byName = new Map(items.map((item) => [item.name, item]));

const packageName = (specifier: string) =>
  specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : specifier.split("/")[0]!;
const withoutVersion = (dependency: string) =>
  dependency.replace(/(?<=.)@[^@/]*$/, "");

function importsOf(text: string) {
  const found = new Set<string>();
  for (const pattern of [
    /\b(?:from|import)\s*\(?\s*"([^"]+)"/g,
    /new URL\(\s*"([^"]+)",\s*import\.meta\.url/g,
  ])
    for (const match of text.matchAll(pattern)) found.add(match[1]!);
  return found;
}

/** The app file an import names, or undefined for a package. */
function resolveFile(from: string, specifier: string) {
  const base = specifier.startsWith("#/")
    ? join(source, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(from), specifier)
      : undefined;
  if (!base) return undefined;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`])
    if (existsSync(candidate) && candidate !== base) return candidate;
  return base;
}

/** The item's own files and those of the @texfolia items it depends on. */
function closure(item: Item, seen = new Set<string>()): Set<string> {
  if (seen.has(item.name)) return new Set();
  seen.add(item.name);
  const files = new Set(item.files.map((file) => resolve(root, file.path)));
  for (const dependency of item.registryDependencies ?? []) {
    const other = dependency.startsWith("@texfolia/")
      ? byName.get(dependency.slice("@texfolia/".length))
      : undefined;
    if (other) for (const file of closure(other, seen)) files.add(file);
  }
  return files;
}

describe("registry.json", () => {
  test("names each item once", () => {
    expect(byName.size).toBe(items.length);
  });

  for (const item of items)
    describe(item.name, () => {
      test("installs each file at its path in the app", () => {
        for (const file of item.files) {
          expect(file.path.startsWith("../web/src/")).toBe(true);
          expect(existsSync(resolve(root, file.path))).toBe(true);
          expect(file.target).toBe(file.path.slice("../web/src/".length));
        }
      });

      test("depends only on what it installs", async () => {
        const files = closure(item);
        const dependencies = new Set(item.dependencies.map(withoutVersion));
        const shadcn = new Set(
          (item.registryDependencies ?? []).filter(
            (name) => !name.startsWith("@"),
          ),
        );
        const used = new Set<string>();
        for (const file of item.files) {
          const path = resolve(root, file.path);
          const text = await Bun.file(path).text();
          for (const specifier of importsOf(text)) {
            const name = `${relative(source, path)} imports ${specifier}`;
            const ui = /^#\/components\/ui\/(.+)$/.exec(specifier)?.[1];
            if (ui) {
              expect(shadcn.has(ui), name).toBe(true);
              continue;
            }
            const target = resolveFile(path, specifier);
            if (target) {
              expect(files.has(target), name).toBe(true);
              continue;
            }
            const pkg = packageName(specifier);
            used.add(pkg);
            if (!provided.has(pkg))
              expect(dependencies.has(pkg), name).toBe(true);
          }
        }
        expect([...dependencies].filter((pkg) => !used.has(pkg))).toEqual([]);
      });

      test("asks for the app's versions", () => {
        for (const dependency of item.dependencies) {
          const name = withoutVersion(dependency);
          const range = versions[name];
          expect(range, `${name} is in apps/web`).toBeDefined();
          // Workspace packages install from npm at their latest version.
          expect(dependency).toBe(
            range!.startsWith("workspace:") ? name : `${name}@${range}`,
          );
        }
      });

      test("depends on items that exist", () => {
        for (const name of item.registryDependencies ?? [])
          if (name.startsWith("@"))
            expect(byName.has(name.slice("@texfolia/".length)), name).toBe(
              true,
            );
      });
    });

  test("publishes every file in components/texfolia", () => {
    const listed = new Set(
      items.flatMap((item) => item.files.map((file) => file.target)),
    );
    for (const name of readdirSync(join(source, "components/texfolia")))
      expect(listed.has(`components/texfolia/${name}`), name).toBe(true);
  });
});
