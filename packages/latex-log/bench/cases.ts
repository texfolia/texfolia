// The benchmark's inputs: every transcript in test/fixtures, and the large
// generated transcripts in bench/transcripts, in the forms each path parses.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { gunzipSync } from "node:zlib";

export type Case = {
  /** fixture/name, or document/engine.variant */
  name: string;
  group: "fixture" | "large";
  log: string;
  paths: string[];
  mainFile: string;
  hints: boolean;
};

const bench = import.meta.dir;
const fixtures = join(bench, "..", "test", "fixtures");

function files(directory: string, skip: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (name === skip) return [];
    return statSync(path).isDirectory() ? files(path, skip) : [path];
  });
}

/** The fixtures the TypeScript tests use, with and without hints. */
export function fixtureCases(): Case[] {
  return readdirSync(fixtures)
    .sort()
    .flatMap((fixture) => {
      const directory = join(fixtures, fixture);
      const paths = files(directory, "transcripts")
        .map((path) => relative(directory, path))
        .sort();
      return readdirSync(join(directory, "transcripts"))
        .sort()
        .flatMap((name) =>
          [false, true].map((hints) => ({
            name: `${fixture}/${name}${hints ? " +hints" : ""}`,
            group: "fixture" as const,
            log: readFileSync(join(directory, "transcripts", name), "utf8"),
            paths,
            mainFile: "main.tex",
            hints,
          })),
        );
    });
}

// apps/compiler/compile.go: maxLogBytes, and how it joins the parts.
const maxLogBytes = 64 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function goTrim(text: string) {
  return text.replace(/^[\t\n\v\f\r \u0085 ]+|[\t\n\v\f\r \u0085 ]+$/g, "");
}

/** The log the compiler returns today: each part capped, main.log cut in the middle. */
export function compilerLog(console: string, transcript: string) {
  const bytes = encoder.encode(transcript);
  const tex =
    bytes.length <= maxLogBytes
      ? transcript
      : decoder.decode(bytes.subarray(0, maxLogBytes / 2)) +
        "\n…\n" +
        decoder.decode(bytes.subarray(bytes.length - maxLogBytes / 2));
  const head = decoder.decode(encoder.encode(console).subarray(0, maxLogBytes));
  return [head, tex].map(goTrim).filter(Boolean).join("\n");
}

/** The whole log, as a parser in the compiler would see it. */
export function fullLog(console: string, transcript: string) {
  return [console, transcript].map(goTrim).filter(Boolean).join("\n");
}

function gunzip(path: string) {
  return decoder.decode(gunzipSync(readFileSync(path)));
}

function documentPaths(document: string) {
  const directory = join(bench, "documents", document);
  if (!existsSync(directory))
    throw new Error(
      `Run "bun bench/documents.ts" first: ${directory} is missing`,
    );
  return files(directory, "")
    .map((path) => relative(directory, path))
    .sort();
}

export const engines = ["pdflatex", "xelatex", "lualatex"] as const;

/**
 * For each large document and engine:
 * - full: latexmk's output and the whole main.log, which a parser in the
 *   compiler sees
 * - compiler: the same, cut to 64 KiB as the compiler returns it today, which
 *   the browser parses
 * - ai: the last 48 KiB of that, with hints, which the AI tool parses
 * - wrapped: main.log at 79 columns, to cover unwrapping
 */
export function largeCases(): Case[] {
  const directory = join(bench, "transcripts");
  return readdirSync(directory)
    .sort()
    .flatMap((document) => {
      const paths = documentPaths(document);
      return engines.flatMap((engine) => {
        const read = (suffix: string) =>
          gunzip(join(directory, document, `${engine}.${suffix}.gz`));
        const console = read("console.log");
        const transcript = read("log");
        const compiler = compilerLog(console, transcript);
        const base = { group: "large" as const, paths, mainFile: "main.tex" };
        return [
          {
            ...base,
            name: `${document}/${engine}.full`,
            log: fullLog(console, transcript),
            hints: false,
          },
          {
            ...base,
            name: `${document}/${engine}.compiler`,
            log: compiler,
            hints: false,
          },
          {
            ...base,
            name: `${document}/${engine}.ai`,
            log: compiler.slice(-48 * 1024),
            hints: true,
          },
          {
            ...base,
            name: `${document}/${engine}.wrapped`,
            log: read("wrapped.log"),
            hints: false,
          },
        ];
      });
    });
}
