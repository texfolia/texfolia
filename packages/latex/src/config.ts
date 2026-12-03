import { parse, TomlError } from "smol-toml";
import * as v from "valibot";

import { type Diagnostic, LineIndex, rangeOf } from "./diagnostics.js";

/** The name of the toolchain config file, read from a project's root. */
export const CONFIG_FILENAME = "texfolia.toml";

// Each key's description is in the schema, so it shows in the generated JSON
// Schema and in editors that read it.
const length = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(0),
  v.maxValue(2 ** 32 - 1),
);
const environments = v.array(v.pipe(v.string(), v.minLength(1)));

/**
 * `[fmt]`: how LaTeX is formatted. The keys and defaults are upstream
 * tex-fmt's, so a `tex-fmt.toml` copies over unchanged. Its `verbosity`,
 * `check`, `print`, `fail-on-change` and `stdin` keys aren't here: they're
 * command-line choices, not formatting.
 */
export const fmtConfigSchema = v.pipe(
  v.strictObject({
    wrap: v.optional(
      v.pipe(v.boolean(), v.description("Wrap long lines. Default true.")),
    ),
    wraplen: v.optional(
      v.pipe(length, v.description("Line length for wrapping. Default 80.")),
    ),
    wrapmin: v.optional(
      v.pipe(
        length,
        v.description(
          "Target minimum length of wrapped lines. Default wraplen - 10, or wraplen when it is under 50.",
        ),
      ),
    ),
    tabsize: v.optional(
      v.pipe(
        v.number(),
        v.integer(),
        v.minValue(0),
        v.maxValue(255),
        v.description("Indentation characters per level. Default 2."),
      ),
    ),
    tabchar: v.optional(
      v.pipe(
        v.picklist(["space", "tab"]),
        v.description('Indent with spaces or tabs. Default "space".'),
      ),
    ),
    "format-tables": v.optional(
      v.pipe(
        v.boolean(),
        v.description("Align the columns of tables. Default false."),
      ),
    ),
    lists: v.optional(
      v.pipe(
        environments,
        v.description(
          "Environments formatted like itemize, besides itemize, enumerate, description, inlineroman and inventory.",
        ),
      ),
    ),
    verbatims: v.optional(
      v.pipe(
        environments,
        v.description(
          "Environments left exactly as written, besides verbatim, Verbatim, lstlisting, minted and comment.",
        ),
      ),
    ),
    "no-indent-envs": v.optional(
      v.pipe(
        environments,
        v.description(
          "Environments whose bodies aren't indented, besides document.",
        ),
      ),
    ),
    "wrap-chars": v.optional(
      v.pipe(
        v.array(v.pipe(v.string(), v.length(1, "Use single characters"))),
        v.description(
          'Single characters lines may wrap after. Default [" "]; a list replaces it, so include " " to keep wrapping at spaces.',
        ),
      ),
    ),
  }),
  v.description(
    "How LaTeX is formatted, with upstream tex-fmt's keys and defaults.",
  ),
);
export type FmtConfig = v.InferOutput<typeof fmtConfigSchema>;

/** A rule's level: its diagnostics' severity, or `off` to turn it off. */
export const ruleLevelSchema = v.picklist([
  "off",
  "error",
  "warning",
  "info",
  "hint",
]);
export type RuleLevel = v.InferOutput<typeof ruleLevelSchema>;

/** `[lint]`: which lint rules run, and how serious their diagnostics are. */
export const lintConfigSchema = v.pipe(
  v.strictObject({
    rules: v.optional(
      v.pipe(
        v.record(
          v.pipe(
            v.string(),
            v.regex(/^[a-z][a-z0-9-]*$/, "Rule codes are lowercase-kebab-case"),
          ),
          ruleLevelSchema,
        ),
        v.description(
          'Levels by rule code, such as unmatched-brace = "off". Rules not listed keep their default level.',
        ),
      ),
    ),
  }),
  v.description("Which lint rules run, and how serious their problems are."),
);
export type LintConfig = v.InferOutput<typeof lintConfigSchema>;

/** The TeX engines `[compile]` can choose. Each runs through latexmk. */
export const compileEngines = ["pdflatex", "xelatex", "lualatex"] as const;
export type CompileEngineName = (typeof compileEngines)[number];

/**
 * A path below the config's folder: no leading `/`, no backslashes, and no
 * empty, `.` or `..` parts.
 */
const relativePath = /^(?!(?:.*\/)?\.{1,2}(?:\/|$))[^/\\]+(?:\/[^/\\]+)*$/;
const texPath =
  /^(?=.*\.tex$)(?!(?:.*\/)?\.{1,2}(?:\/|$))[^/\\]+(?:\/[^/\\]+)*$/;

/** Whether a path names a file below the config's folder. */
export const isRelativeConfigPath = (path: string) => relativePath.test(path);

/** `[compile]`: what Texfolia compiles, and with which engine. */
export const compileConfigSchema = v.pipe(
  v.strictObject({
    main: v.optional(
      v.pipe(
        v.string(),
        v.regex(texPath, "Use a .tex file, relative to texfolia.toml"),
        v.description(
          "The document to compile, relative to texfolia.toml. Default main.tex, else the first .tex file, outermost folders first.",
        ),
      ),
    ),
    engine: v.optional(
      v.pipe(
        v.picklist(compileEngines),
        v.description(
          'The TeX engine, run through latexmk. Default "pdflatex".',
        ),
      ),
    ),
  }),
  v.description("What Texfolia compiles, and with which engine."),
);
export type CompileConfig = v.InferOutput<typeof compileConfigSchema>;

/** The languages `[spelling]` can check, as BCP 47 tags, or `off`. */
export const spellingLanguages = ["en-US", "en-GB", "en-CA", "off"] as const;
export type SpellingLanguageName = (typeof spellingLanguages)[number];

/** `[spelling]`: how the editor checks spelling and grammar. */
export const spellingConfigSchema = v.pipe(
  v.strictObject({
    language: v.optional(
      v.pipe(
        v.picklist(spellingLanguages),
        v.description(
          'The language spelling is checked in, or "off". Default "en-US".',
        ),
      ),
    ),
    grammar: v.optional(
      v.pipe(
        v.boolean(),
        v.description("Check grammar as well as spelling. Default true."),
      ),
    ),
  }),
  v.description("How the editor checks spelling and grammar."),
);
export type SpellingConfig = v.InferOutput<typeof spellingConfigSchema>;

/** The contents of `texfolia.toml`. Every table and key is optional. */
export const configSchema = v.strictObject({
  compile: v.optional(compileConfigSchema),
  fmt: v.optional(fmtConfigSchema),
  lint: v.optional(lintConfigSchema),
  spelling: v.optional(spellingConfigSchema),
});
export type Config = v.InferOutput<typeof configSchema>;
export type ParseConfigResult =
  | { config: Config; diagnostics: [] }
  | { config: undefined; diagnostics: Diagnostic[] };

/**
 * Reads a `texfolia.toml`. A file that isn't valid TOML or doesn't match the
 * schema gives no config and `config` diagnostics, which tools should report
 * instead of running with part of the config.
 */
export function parseConfig(
  text: string,
  path: string = CONFIG_FILENAME,
): ParseConfigResult {
  let data: unknown;
  try {
    data = parse(text);
  } catch (error) {
    if (!(error instanceof TomlError)) throw error;
    return {
      config: undefined,
      diagnostics: [
        {
          source: "config",
          code: "invalid-toml",
          severity: "error",
          message: firstLine(error.message),
          path,
          line: error.line,
          column: error.column,
        },
      ],
    };
  }

  const result = v.safeParse(configSchema, data);
  if (result.success) return { config: result.output, diagnostics: [] };

  const index = new LineIndex(text);
  return {
    config: undefined,
    diagnostics: result.issues.map((issue) => {
      const keys = (issue.path ?? []).map((item) => String(item.key));
      const unknown = issue.type === "strict_object";
      const at = locateKey(text, index, keys);
      return {
        source: "config",
        code: unknown ? "unknown-key" : "invalid-value",
        severity: "error",
        message: `${keys.join(".") || "Config"}: ${
          unknown ? "Unknown key" : issue.message
        }`,
        path,
        ...at,
      } satisfies Diagnostic;
    }),
  };
}

function firstLine(message: string): string {
  return message.split("\n", 1)[0]!.trim();
}

/**
 * The range of a key in the file, found by searching for its name after its
 * table's header. smol-toml doesn't report where values are, and config
 * files are small, so a search is enough; a key it can't find (one inside an
 * inline table, say) points at line 1.
 */
function locateKey(
  text: string,
  index: LineIndex,
  keys: string[],
): Pick<Diagnostic, "line" | "column" | "endLine" | "endColumn"> {
  const key = keys.at(-1);
  if (!key) return { line: 1 };
  const header = keys.length > 1 ? keys.slice(0, -1).join(".") : undefined;
  let start = 0;
  if (header) {
    const match = new RegExp(
      String.raw`^[ \t]*\[[ \t]*${escape(header)}[ \t]*\]`,
      "m",
    ).exec(text);
    if (match) start = match.index + match[0].length;
  }
  const pattern = new RegExp(
    String.raw`^[ \t]*(?:${escape(key)}|"${escape(key)}"|'${escape(key)}')[ \t]*=`,
    "gm",
  );
  pattern.lastIndex = start;
  const match =
    pattern.exec(text) ??
    new RegExp(
      String.raw`^[ \t]*\[[ \t]*${escape(keys.join("."))}[ \t]*\]`,
      "m",
    ).exec(text);
  if (!match) return { line: 1 };
  const name = match[0].trim().replace(/[ \t]*=$/, "");
  const from = match.index + match[0].indexOf(name);
  return rangeOf(index, from, from + name.length);
}

function escape(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}
