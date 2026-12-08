import initWasm, { Formatter, type InitInput } from "./wasm/fmt.js";

/**
 * Which messages `logs` includes. The formatter only reports warnings, so
 * `"error"` and `"quiet"` leave `logs` empty and every other level keeps the
 * warnings. The names are tex-fmt's, so its configs keep working.
 */
export type TexFmtVerbosity =
  | "error"
  | "quiet"
  | "warn"
  | "info"
  | "verbose"
  | "trace";

/**
 * Every formatting option of `texfolia.toml`'s `[fmt]` table (tex-fmt's
 * `tex-fmt.toml` keys, in camelCase). Leaving an option out uses its default.
 */
export type TexFmtOptions = {
  /** Wrap long lines. `wrap`, default `true`. */
  wrap?: boolean;
  /** The longest line before it is wrapped. `wraplen`, default `80`. */
  wraplen?: number;
  /**
   * The shortest line wrapping aims for. `wrapmin`. Defaults to
   * `wraplen - 10`, or `wraplen` when it is under 50, and is capped at
   * `wraplen`.
   */
  wrapmin?: number;
  /** Indentation characters per level, from 0 to 255. `tabsize`, default `2`. */
  tabsize?: number;
  /**
   * Character to indent with. `tabchar`, default `"space"`. With `"tab"`,
   * each level uses `tabsize` tabs.
   */
  tabchar?: "space" | "tab";
  /** Align the columns of `tabular` environments. `format-tables`, default `false`. */
  formatTables?: boolean;
  /**
   * List environments formatted like `itemize`, added to `itemize`,
   * `enumerate`, `description`, `inlineroman` and `inventory`. `lists`.
   */
  lists?: readonly string[];
  /**
   * Environments left exactly as written, added to `verbatim`, `Verbatim`,
   * `lstlisting`, `minted`, `comment` and the parser's own (`verbatim*`,
   * `BVerbatim`, `LVerbatim`, `alltt`). `verbatims`.
   */
  verbatims?: readonly string[];
  /** Environments whose bodies aren't indented, added to `document`. `no-indent-envs`. */
  noIndentEnvs?: readonly string[];
  /**
   * Single characters after which lines may be wrapped. `wrap-chars`,
   * default `[" "]`. A non-empty list replaces the default, so include
   * `" "` to keep wrapping at spaces.
   */
  wrapChars?: readonly string[];
  /** Which messages `logs` includes. `verbosity`, default `"warn"`. */
  verbosity?: TexFmtVerbosity;
};

/** The `texfolia.toml` / `tex-fmt.toml` key for each option. */
export const texFmtConfigKeys = {
  wrap: "wrap",
  wraplen: "wraplen",
  wrapmin: "wrapmin",
  tabsize: "tabsize",
  tabchar: "tabchar",
  formatTables: "format-tables",
  lists: "lists",
  verbatims: "verbatims",
  noIndentEnvs: "no-indent-envs",
  wrapChars: "wrap-chars",
  verbosity: "verbosity",
} as const satisfies Record<keyof TexFmtOptions, string>;

/**
 * Options under their config names, as written in the `[fmt]` table of
 * `texfolia.toml` or in a `tex-fmt.toml`.
 */
export type TexFmtConfig = {
  -readonly [
    K in keyof TexFmtOptions as (typeof texFmtConfigKeys)[K]
  ]?: TexFmtOptions[K];
};

const optionNames = new Map(
  (Object.keys(texFmtConfigKeys) as (keyof TexFmtOptions)[]).map(
    (option) => [texFmtConfigKeys[option] as string, option] as const,
  ),
);

/**
 * Converts options under their config names, such as the `[fmt]` table of
 * `texfolia.toml`, into `TexFmtOptions`. Other keys are left out. Values are
 * checked when formatting.
 */
export function texFmtOptionsFromConfig(
  config: TexFmtConfig | Readonly<Record<string, unknown>>,
): TexFmtOptions {
  const options: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    const option = optionNames.get(key);
    if (option && value !== undefined) options[option] = value;
  }
  return options;
}

/** Result returned by `formatLatex`. */
export type TexFmtResult = {
  output: string;
  /**
   * The formatter's warnings at the chosen `verbosity`, one per line, such
   * as `Line 4: This line is too long and has nowhere to wrap.`
   */
  logs: string;
};

/** Replace `from` to `to` (UTF-16 offsets into the input) with `insert`. */
export type FormatEdit = { from: number; to: number; insert: string };

/** Result returned by `formatEdits`. */
export type FormatEditsResult = {
  /** Sorted, non-overlapping edits; empty when the input is formatted. */
  edits: FormatEdit[];
  logs: string;
};

/** Options for loading the WebAssembly module. */
export type TexFmtInitOptions = {
  /** Custom URL to `fmt_bg.wasm`. Defaults to the bundled WASM asset. */
  wasmUrl?: string | URL;
  /** Preloaded WASM bytes, Response, or compiled `WebAssembly.Module`. */
  wasmModule?: InitInput | Promise<InitInput>;
};

const verbosities: ReadonlySet<string> = new Set<TexFmtVerbosity>([
  "error",
  "quiet",
  "warn",
  "info",
  "verbose",
  "trace",
]);

const maxLength = 2 ** 32 - 1;

function integer(name: keyof TexFmtOptions, value: number, max: number) {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(
      `Format option ${name} must be an integer from 0 to ${max}.`,
    );
  }
  return value;
}

function names(name: keyof TexFmtOptions, values: readonly string[] = []) {
  if (
    !Array.isArray(values) ||
    values.some((value) => typeof value !== "string")
  ) {
    throw new RangeError(`Format option ${name} must list environment names.`);
  }
  return [...values];
}

/** The formatter for `options`, checking them first. */
function formatterFor(options: TexFmtOptions): Formatter {
  const wraplen = integer("wraplen", options.wraplen ?? 80, maxLength);
  const wrapmin =
    options.wrapmin === undefined
      ? undefined
      : integer("wrapmin", options.wrapmin, maxLength);
  const tabsize = integer("tabsize", options.tabsize ?? 2, 255);
  if (
    options.tabchar !== undefined &&
    options.tabchar !== "space" &&
    options.tabchar !== "tab"
  ) {
    throw new RangeError('Format option tabchar must be "space" or "tab".');
  }
  const wrapChars = options.wrapChars ?? [];
  if (wrapChars.some((value) => [...value].length !== 1)) {
    throw new RangeError(
      "Format option wrapChars must list single characters.",
    );
  }
  if (options.verbosity !== undefined && !verbosities.has(options.verbosity)) {
    throw new RangeError(
      `Format option verbosity must be one of ${[...verbosities].join(", ")}.`,
    );
  }
  return new Formatter(
    options.wrap ?? true,
    wraplen,
    wrapmin,
    tabsize,
    options.tabchar === "tab",
    options.formatTables ?? false,
    names("lists", options.lists),
    names("verbatims", options.verbatims),
    names("noIndentEnvs", options.noIndentEnvs),
    wrapChars.join(""),
  );
}

// Editors format with the same options over and over: keep the last ones.
let cached: { key: string; formatter: Formatter } | undefined;

function formatter(options: TexFmtOptions): Formatter {
  const key = JSON.stringify(options);
  if (cached?.key !== key) {
    const created = formatterFor(options);
    cached?.formatter.free();
    cached = { key, formatter: created };
  }
  return cached.formatter;
}

function logs(formatter: Formatter, verbosity: TexFmtVerbosity | undefined) {
  if (verbosity === "error" || verbosity === "quiet") return "";
  const warnings = formatter.warnings();
  if (!warnings) return "";
  return warnings
    .split("\n")
    .map((warning) => {
      const tab = warning.indexOf("\t");
      return `Line ${warning.slice(0, tab)}: ${warning.slice(tab + 1)}`;
    })
    .join("\n");
}

async function resolveDefaultWasmInput(): Promise<InitInput> {
  const url = new URL("./wasm/fmt_bg.wasm", import.meta.url);
  // In Node/Bun (file: URL), fetch() does not always read local files, so read
  // directly from disk when running outside a browser/worker.
  if (url.protocol === "file:") {
    const specifier = "node:fs/promises";
    const fs = (await import(/* @vite-ignore */ specifier)) as {
      readFile: (path: URL) => Promise<Uint8Array>;
    };
    return fs.readFile(url);
  }
  return url;
}

let initialized: Promise<void> | undefined;

/**
 * Loads the WebAssembly module. Safe to call more than once: later calls
 * reuse the first one's promise.
 */
export function initTexFmt(options: TexFmtInitOptions = {}): Promise<void> {
  initialized ??= (async () => {
    const input =
      options.wasmModule ??
      options.wasmUrl ??
      (await resolveDefaultWasmInput());
    await initWasm({ module_or_path: input });
  })().catch((error: unknown) => {
    initialized = undefined;
    throw error;
  });
  return initialized;
}

async function runFormat(
  input: string,
  options: TexFmtOptions,
  initOptions?: TexFmtInitOptions,
): Promise<TexFmtResult> {
  await initTexFmt(initOptions);
  const instance = formatter(options);
  const output = instance.format(input);
  return { output, logs: logs(instance, options.verbosity) };
}

async function runFormatEdits(
  input: string,
  options: TexFmtOptions,
  initOptions?: TexFmtInitOptions,
): Promise<FormatEditsResult> {
  await initTexFmt(initOptions);
  const instance = formatter(options);
  const numbers = instance.formatEdits(input);
  const edits: FormatEdit[] = [];
  if (numbers.length) {
    const inserted = instance.inserted();
    let start = 0;
    for (let i = 0; i < numbers.length; i += 3) {
      const end = numbers[i + 2]!;
      edits.push({
        from: numbers[i]!,
        to: numbers[i + 1]!,
        insert: inserted.slice(start, end),
      });
      start = end;
    }
  }
  return { edits, logs: logs(instance, options.verbosity) };
}

/**
 * Formats LaTeX (or BibTeX, `.sty` and `.cls` source). Throws a `RangeError`
 * for an option value that isn't valid.
 */
export function formatLatex(
  input: string,
  options: TexFmtOptions = {},
): Promise<TexFmtResult> {
  return runFormat(input, options);
}

/**
 * The edits that format `input`, instead of the whole output: what an editor
 * applies to keep cursors, selections and history. Only whitespace changes,
 * plus the `% ` that starts a wrapped comment line.
 */
export function formatEdits(
  input: string,
  options: TexFmtOptions = {},
): Promise<FormatEditsResult> {
  return runFormatEdits(input, options);
}

/** `formatLatex` and `formatEdits` with their own way to load the module. */
export function createTexFmt(initOptions: TexFmtInitOptions = {}) {
  return {
    init: () => initTexFmt(initOptions),
    format: (input: string, options: TexFmtOptions = {}) =>
      runFormat(input, options, initOptions),
    formatEdits: (input: string, options: TexFmtOptions = {}) =>
      runFormatEdits(input, options, initOptions),
  };
}
