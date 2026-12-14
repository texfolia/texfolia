import type katexModule from "katex";

import type { LatexMacroMap, MathRange } from "~/features/editor/math/math";

type Katex = typeof katexModule;

type MacroContext = {
  consumeArgs: (count: number) => unknown;
};

type KatexMacros = Record<string, string | ((context: MacroContext) => string)>;

export type MathRenderResult =
  | { ok: true; html: string }
  | { ok: false; error: string };

const MAX_MATH_SOURCE_LENGTH = 20_000;

const environmentAliases: Record<string, string> = {
  multline: "gathered",
  "multline*": "gathered",
  flalign: "align",
  "flalign*": "align*",
  eqnarray: "align",
  "eqnarray*": "align*",
};

const defaultMacros: KatexMacros = {
  "\\label": (context) => {
    context.consumeArgs(1);
    return "";
  },
};

let loadedKatex: Katex | null = null;
let pendingKatex: Promise<Katex> | null = null;

/** Returns KaTeX synchronously if it has already been loaded, otherwise null. */
export function getLoadedMathRenderer(): Katex | null {
  return loadedKatex;
}

/**
 * Lazily loads KaTeX and its bundled stylesheet (including local woff2 fonts)
 * from the app's own origin. Fails gracefully and retries on a subsequent call.
 */
function loadMathRenderer(): Promise<Katex> {
  if (loadedKatex) return Promise.resolve(loadedKatex);
  if (!pendingKatex) {
    pendingKatex = Promise.all([
      import("katex"),
      import("katex/dist/katex.min.css"),
    ]).then(
      ([mod]) => {
        loadedKatex = mod.default;
        pendingKatex = null;
        return loadedKatex;
      },
      (error: unknown) => {
        pendingKatex = null;
        throw error;
      },
    );
  }
  return pendingKatex;
}

/**
 * Normalizes LaTeX math environments that KaTeX does not natively implement
 * (such as `multline`, `flalign`, and `eqnarray`) into close KaTeX equivalents.
 */
export function prepareMathSource(
  range: Pick<MathRange, "tex" | "environment">,
): string {
  const env = range.environment;
  if (!env) return range.tex;
  const alias = environmentAliases[env];
  if (!alias) return range.tex;

  const escaped = env.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const beginRe = new RegExp(`^\\\\begin\\s*\\{\\s*${escaped}\\s*\\}`);
  const endRe = new RegExp(`\\\\end\\s*\\{\\s*${escaped}\\s*\\}$`);
  return range.tex
    .replace(beginRe, `\\begin{${alias}}`)
    .replace(endRe, `\\end{${alias}}`);
}

function formatKatexError(error: unknown): string {
  if (!(error instanceof Error)) return "Unable to render equation.";
  return error.message.replace(/^KaTeX parse error:\s*/i, "").trim();
}

/**
 * Renders a LaTeX math range to HTML using a loaded KaTeX instance.
 * Never throws; invalid or unsupported LaTeX returns `{ ok: false, error }`.
 */
export function renderMathWithKatex(
  katex: Katex,
  range: Pick<MathRange, "tex" | "displayMode" | "environment">,
  userMacros?: LatexMacroMap,
): MathRenderResult {
  const source = prepareMathSource(range);
  if (source.length > MAX_MATH_SOURCE_LENGTH) {
    return {
      ok: false,
      error: "Equation is too large for live preview.",
    };
  }

  // Fresh shallow copy per render because KaTeX may mutate macros during \def.
  const macros: KatexMacros = {
    ...defaultMacros,
    ...userMacros,
  };

  try {
    const html = katex.renderToString(source, {
      displayMode: range.displayMode,
      throwOnError: true,
      strict: false,
      trust: false,
      maxExpand: 1000,
      maxSize: 10,
      macros,
    });
    return { ok: true, html };
  } catch (error) {
    return { ok: false, error: formatKatexError(error) };
  }
}

/**
 * Lazily loads KaTeX if needed and renders the given math range.
 */
export async function renderLatexMath(
  range: Pick<MathRange, "tex" | "displayMode" | "environment">,
  userMacros?: LatexMacroMap,
): Promise<MathRenderResult> {
  try {
    const katex = await loadMathRenderer();
    return renderMathWithKatex(katex, range, userMacros);
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? `Equation preview unavailable: ${error.message}`
          : "Equation preview could not be loaded.",
    };
  }
}
