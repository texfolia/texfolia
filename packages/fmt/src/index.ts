import initWasm, { type InitInput, main as wasmMain } from "./wasm/tex_fmt.js";

/** Log levels tex-fmt accepts for `verbosity`. `quiet` and `verbose` are upstream aliases of `error` and `info`. */
export type TexFmtVerbosity =
  | "error"
  | "quiet"
  | "warn"
  | "info"
  | "verbose"
  | "trace";

/**
 * Every `tex-fmt.toml` option that affects formatting, with upstream's names
 * in camelCase. Leaving an option out uses upstream's default.
 */
export type TexFmtOptions = {
  /** Wrap long lines. Upstream `wrap`, default `true`. */
  wrap?: boolean;
  /** Line length for wrapping. Upstream `wraplen`, default `80`. */
  wraplen?: number;
  /**
   * Target minimum length for wrapped lines. Upstream `wrapmin`. Defaults to
   * `wraplen - 10`, or `wraplen` when it is under 50, and is capped at
   * `wraplen`.
   */
  wrapmin?: number;
  /** Indentation characters per level, from 0 to 255. Upstream `tabsize`, default `2`. */
  tabsize?: number;
  /**
   * Character to indent with. Upstream `tabchar`, default `"space"`. With
   * `"tab"`, each level uses `tabsize` tabs.
   */
  tabchar?: "space" | "tab";
  /** Align the columns of tables. Upstream `format-tables`, default `false`. */
  formatTables?: boolean;
  /**
   * List environments formatted like `itemize`, added to upstream's
   * `itemize`, `enumerate`, `description`, `inlineroman` and `inventory`.
   * Upstream `lists`.
   */
  lists?: readonly string[];
  /**
   * Environments left exactly as written, added to upstream's `verbatim`,
   * `Verbatim`, `lstlisting`, `minted` and `comment`. Upstream `verbatims`.
   */
  verbatims?: readonly string[];
  /**
   * Environments whose bodies aren't indented, added to upstream's
   * `document`. Upstream `no-indent-envs`.
   */
  noIndentEnvs?: readonly string[];
  /**
   * Single characters after which lines may be wrapped. Upstream
   * `wrap-chars`, default `[" "]`. A non-empty list replaces the default, so
   * include `" "` to keep wrapping at spaces.
   */
  wrapChars?: readonly string[];
  /** Which messages `logs` includes. Upstream `verbosity`, default `"warn"`. */
  verbosity?: TexFmtVerbosity;
};

/**
 * The `tex-fmt.toml` key for each option.
 *
 * Upstream's `check`, `print`, `fail-on-change` and `stdin` keys aren't
 * options here: they choose what the command-line tool does with files, and
 * the WebAssembly entry point ignores them.
 */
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
 * Options under their `tex-fmt.toml` names, as written in a `tex-fmt.toml` or
 * in the `[fmt]` table of `texfolia.toml`.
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
 * Converts options under their `tex-fmt.toml` names, such as the `[fmt]`
 * table of `texfolia.toml`, into `TexFmtOptions`. Keys tex-fmt doesn't read
 * are left out. Values are checked when formatting.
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

/**
 * Result returned by `formatLatex`.
 */
export type TexFmtResult = {
  output: string;
  /** tex-fmt's log messages at the chosen `verbosity`, one per line. */
  logs: string;
};

/**
 * Options for initializing the `tex-fmt` WebAssembly module.
 */
export type TexFmtInitOptions = {
  /** Custom URL to `tex_fmt_bg.wasm`. Defaults to the bundled WASM asset. */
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

// tex-fmt stores lengths as a wasm32 usize and tabsize as a u8, and panics on
// values that don't fit, so reject them before they reach the module.
const maxLength = 2 ** 32 - 1;

function integer(
  name: keyof TexFmtOptions,
  value: number,
  max: number,
): string {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(
      `tex-fmt option ${name} must be an integer from 0 to ${max}.`,
    );
  }
  return String(value);
}

function strings(values: readonly string[]): string {
  return `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
}

/**
 * Serializes `TexFmtOptions` into a `tex-fmt.toml` configuration string.
 * Throws a `RangeError` for a value tex-fmt can't read.
 */
export function buildTexFmtConfig(options: TexFmtOptions = {}): string {
  const lines: string[] = [];
  const set = (name: keyof TexFmtOptions, value: string) =>
    lines.push(`${texFmtConfigKeys[name]} = ${value}`);

  if (options.wrap !== undefined) set("wrap", String(options.wrap));
  if (options.wraplen !== undefined) {
    set("wraplen", integer("wraplen", options.wraplen, maxLength));
  }
  if (options.wrapmin !== undefined) {
    set("wrapmin", integer("wrapmin", options.wrapmin, maxLength));
  }
  if (options.tabsize !== undefined) {
    set("tabsize", integer("tabsize", options.tabsize, 255));
  }
  if (options.tabchar !== undefined) {
    if (options.tabchar !== "space" && options.tabchar !== "tab") {
      throw new RangeError('tex-fmt option tabchar must be "space" or "tab".');
    }
    set("tabchar", JSON.stringify(options.tabchar));
  }
  if (options.formatTables !== undefined) {
    set("formatTables", String(options.formatTables));
  }
  if (options.lists?.length) set("lists", strings(options.lists));
  if (options.verbatims?.length) set("verbatims", strings(options.verbatims));
  if (options.noIndentEnvs?.length) {
    set("noIndentEnvs", strings(options.noIndentEnvs));
  }
  if (options.wrapChars?.length) {
    // Upstream reads each entry as exactly one Unicode character.
    if (options.wrapChars.some((value) => [...value].length !== 1)) {
      throw new RangeError(
        "tex-fmt option wrapChars must list single characters.",
      );
    }
    set("wrapChars", strings(options.wrapChars));
  }
  if (options.verbosity !== undefined) {
    if (!verbosities.has(options.verbosity)) {
      throw new RangeError(
        `tex-fmt option verbosity must be one of ${[...verbosities].join(", ")}.`,
      );
    }
    set("verbosity", JSON.stringify(options.verbosity));
  }
  return lines.join("\n");
}

async function resolveDefaultWasmInput(): Promise<InitInput> {
  const url = new URL("./wasm/tex_fmt_bg.wasm", import.meta.url);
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
 * Initializes the `tex-fmt` WebAssembly module. Safe to call multiple times;
 * subsequent calls reuse the initial promise.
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
  const config = buildTexFmtConfig(options);
  await initTexFmt(initOptions);
  const raw = wasmMain(input, config) as { output?: string; logs?: string };
  if (typeof raw?.output !== "string") {
    throw new Error("tex-fmt returned an unexpected result.");
  }
  return {
    output: raw.output,
    logs: typeof raw.logs === "string" ? raw.logs : "",
  };
}

export function formatLatex(
  input: string,
  options: TexFmtOptions = {},
): Promise<TexFmtResult> {
  return runFormat(input, options);
}

export function createTexFmt(initOptions: TexFmtInitOptions = {}) {
  return {
    init: () => initTexFmt(initOptions),
    format: (input: string, options: TexFmtOptions = {}) =>
      runFormat(input, options, initOptions),
  };
}
