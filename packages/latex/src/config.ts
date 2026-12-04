import type { Diagnostic } from "./diagnostics.js";

// texfolia.toml is read by the Rust core (crates/texfolia_core/src/config.rs)
// everywhere: the texfolia command, its language server, and in JavaScript
// through `parseConfig` from @texfolia/lint. These are the shapes it returns.
// schemas/texfolia.schema.json describes the file for editors.

/** The name of the toolchain config file, read from a project's root. */
export const CONFIG_FILENAME = "texfolia.toml";

/**
 * `[fmt]`: how LaTeX is formatted. The keys and defaults are upstream
 * tex-fmt's, so a `tex-fmt.toml` copies over unchanged. Its `verbosity`,
 * `check`, `print`, `fail-on-change` and `stdin` keys aren't here: they're
 * command-line choices, not formatting.
 */
export type FmtConfig = {
  /** Wrap long lines. Default true. */
  wrap?: boolean;
  /** Line length for wrapping. Default 80. */
  wraplen?: number;
  /** Target minimum length of wrapped lines. Default wraplen - 10, or wraplen under 50. */
  wrapmin?: number;
  /** Indentation characters per level, 0 to 255. Default 2. */
  tabsize?: number;
  /** Indent with spaces or tabs. Default "space". */
  tabchar?: "space" | "tab";
  /** Align the columns of tables. Default false. */
  "format-tables"?: boolean;
  /** Environments formatted like itemize, besides the built-in ones. */
  lists?: string[];
  /** Environments left exactly as written, besides the built-in ones. */
  verbatims?: string[];
  /** Environments whose bodies aren't indented, besides document. */
  "no-indent-envs"?: string[];
  /** Single characters lines may wrap after. Default [" "]. */
  "wrap-chars"?: string[];
};

/** A rule's level: its diagnostics' severity, or `off` to turn it off. */
export const ruleLevels = ["off", "error", "warning", "info", "hint"] as const;
export type RuleLevel = (typeof ruleLevels)[number];

/** Whether a value is a rule level, such as one read from `[lint.rules]`. */
export const isRuleLevel = (value: unknown): value is RuleLevel =>
  (ruleLevels as readonly unknown[]).includes(value);

/** `[lint]`: which lint rules run, and how serious their diagnostics are. */
export type LintConfig = {
  /** Levels by rule code. Rules not listed keep their default level. */
  rules?: Record<string, RuleLevel>;
};

/** The TeX engines `[compile]` can choose. Each runs through latexmk. */
export const compileEngines = ["pdflatex", "xelatex", "lualatex"] as const;
export type CompileEngineName = (typeof compileEngines)[number];

/** `[compile]`: what Texfolia compiles, and with which engine. */
export type CompileConfig = {
  /** The document to compile, a .tex path relative to texfolia.toml. */
  main?: string;
  /** The TeX engine. Default "pdflatex". */
  engine?: CompileEngineName;
};

/** The languages `[spelling]` can check, as BCP 47 tags, or `off`. */
export const spellingLanguages = ["en-US", "en-GB", "en-CA", "off"] as const;
export type SpellingLanguageName = (typeof spellingLanguages)[number];

/** `[spelling]`: how the editor checks spelling and grammar. */
export type SpellingConfig = {
  /** The language spelling is checked in, or "off". Default "en-US". */
  language?: SpellingLanguageName;
  /** Check grammar as well as spelling. Default true. */
  grammar?: boolean;
};

/** The contents of `texfolia.toml`. Every table and key is optional. */
export type Config = {
  compile?: CompileConfig;
  fmt?: FmtConfig;
  lint?: LintConfig;
  spelling?: SpellingConfig;
};

/**
 * What reading a `texfolia.toml` gives. A file that isn't valid TOML, or has
 * a key that isn't valid, gives no config and `config` errors pointing at the
 * mistake; tools report them instead of running with part of the config. A
 * valid file can still have warnings, such as `[lint.rules]` codes no rule
 * has.
 */
export type ParseConfigResult = {
  config?: Config;
  diagnostics: Diagnostic[];
};
