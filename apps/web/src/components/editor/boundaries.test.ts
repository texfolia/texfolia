import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

// Editor components take their data as props. They, and the hooks and
// helpers they import, stay out of the app's providers, routes, services and
// LaTeX tooling; route wrappers add those.
const source = resolve(import.meta.dir, "../..");
const forbidden = [
  /^#\/providers\//,
  /^#\/routes\//,
  /^#\/components\/(?!ui\/|editor\/)/,
  /^@texfolia\//,
];

function importsOf(text: string) {
  return [...text.matchAll(/\b(?:from|import)\s*\(?\s*"([^"]+)"/g)].map(
    (match) => match[1]!,
  );
}

function resolveFile(from: string, specifier: string) {
  const base = specifier.startsWith("#/")
    ? join(source, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(from), specifier)
      : undefined;
  if (!base) return undefined;
  return [`${base}.ts`, `${base}.tsx`, base].find(
    (candidate) => existsSync(candidate) && /\.tsx?$/.test(candidate),
  );
}

test("editor components import no app code, directly or through helpers", async () => {
  const directory = join(source, "components/editor");
  const queue = readdirSync(directory)
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"))
    .map((name) => join(directory, name));
  const seen = new Set(queue);
  const problems: string[] = [];
  for (const file of queue) {
    for (const specifier of importsOf(await Bun.file(file).text())) {
      if (forbidden.some((pattern) => pattern.test(specifier))) {
        problems.push(`${relative(source, file)} imports ${specifier}`);
        continue;
      }
      // shadcn primitives are generated and checked elsewhere.
      if (specifier.startsWith("#/components/ui/")) continue;
      const next = resolveFile(file, specifier);
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  expect(problems).toEqual([]);
});
