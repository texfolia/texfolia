import {
  type Diagnostic,
  type FileDiagnostic,
  LineIndex,
  rangeOf,
} from "@texfolia/latex";
import type {
  AnalysisDocument,
  IncludeSymbol,
  OutlineItem,
  SymbolAt,
} from "@texfolia/lint";

import { bibEntryKeys, similarKeys } from "./bibtex";
import type { OutlineEntry } from "./outline";

export type { FileDiagnostic };

/** The codes of the problems that project analysis reports. */
export type ProjectDiagnosticCode =
  | "undefined-label"
  | "unknown-citation"
  | "duplicate-bib-key"
  | "unused-bib-entry"
  | "missing-file"
  | "unused-image";

/**
 * The undefined key of an `unknown-citation` diagnostic, which "Add
 * reference" defines. The diagnostic's fixes replace the key with defined
 * keys it may be a typo of.
 */
export function unknownCitationKey(diagnostic: Diagnostic): string | undefined {
  const key = diagnostic.data?.key;
  return diagnostic.code === "unknown-citation" && typeof key === "string"
    ? key
    : undefined;
}

/**
 * The image an `unused-image` diagnostic is about. The diagnostic is about the
 * whole file, so its line means nothing.
 */
export function unusedImagePath(
  diagnostic: FileDiagnostic,
): string | undefined {
  return diagnostic.code === "unused-image" ? diagnostic.path : undefined;
}

export type FileSymbols = {
  text: string;
  labels: string[];
  citations: SymbolAt[];
  references: SymbolAt[];
  bibliography: SymbolAt[];
  includes: IncludeSymbol[];
  graphicsPaths: string[];
  packages: string[];
  commands: string[];
  outline: OutlineItem[];
};

export type LatexAnalysis = {
  labels: string[];
  citations: string[];
  commands: string[];
  problems: FileDiagnostic[];
};

export const emptyAnalysis: LatexAnalysis = {
  labels: [],
  citations: [],
  commands: [],
  problems: [],
};

const texFile = /\.(?:tex|ltx|sty|cls)$/i;

export const isTexPath = (path: string) => texFile.test(path);

/**
 * What a file defines and uses. `document` is the parsed file, if it is LaTeX.
 */
export function fileSymbols(
  path: string,
  text: string,
  document: AnalysisDocument | undefined,
): FileSymbols {
  if (document) return { text, bibliography: [], ...document.symbols() };
  return {
    text,
    labels: [],
    citations: [],
    references: [],
    // Commented-out entries keep their length, so offsets stay right.
    bibliography: /\.bib$/i.test(path)
      ? bibEntryKeys(
          text.replace(/\\%|%.*/g, (match) =>
            match === "\\%" ? match : " ".repeat(match.length),
          ),
        )
      : [],
    includes: [],
    graphicsPaths: [],
    packages: [],
    commands: [],
    outline: [],
  };
}

const imageExtension = /\.(?:pdf|png|jpe?g|eps|svg|webp|bmp|tiff?)$/i;
const unusedImageAssetExtension =
  /\.(?:png|jpe?g|gif|webp|bmp|tiff?|svg|eps|avif)$/i;

export function isIncludePath(command: string, path: string) {
  if (command === "includegraphics") return imageExtension.test(path);
  if (command === "bibliography" || command === "addbibresource")
    return /\.bib$/i.test(path);
  return texFile.test(path);
}

function normalizeRelativePath(path: string) {
  const parts: string[] = [];
  for (const segment of path.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (parts.length && parts.at(-1) !== "..") parts.pop();
      else parts.push("..");
    } else {
      parts.push(segment);
    }
  }
  return parts.join("/");
}

const fileLineIndexes = new WeakMap<FileSymbols, LineIndex>();

/**
 * Checks the project's files against each other: references to labels,
 * citations of bibliography keys, included files, and unused bibliography
 * entries and images. `catalog` lists the commands each package defines, for
 * completions.
 */
export function analyzeProject(
  files: ReadonlyMap<string, FileSymbols>,
  paths: readonly string[],
  catalog: Readonly<Record<string, readonly string[]>>,
  options?: { includeCommands?: boolean },
): LatexAnalysis {
  const includeCommands = options?.includeCommands ?? true;
  const labels = new Set<string>();
  const keys = new Set<string>();
  const cited = new Set<string>();
  const commands = new Set<string>();
  const problems: FileDiagnostic[] = [];
  const available = new Set(paths);
  const byExtensionless = new Map<string, string[]>();
  for (const projectPath of paths) {
    const stem = projectPath.replace(/\.[^/.]+$/, "");
    const list = byExtensionless.get(stem);
    if (list) list.push(projectPath);
    else byExtensionless.set(stem, [projectPath]);
  }
  const graphicsPaths = new Set<string>();
  const referencedAssets = new Set<string>();
  // The first definition of each key, without case as BibTeX compares them.
  const defined = new Map<string, { path: string; from: number }>();
  const duplicates = new Map<SymbolAt, { path: string; from: number }>();
  for (const [path, file] of files) {
    for (const label of file.labels) labels.add(label);
    for (const entry of file.bibliography) {
      keys.add(entry.key);
      const first = defined.get(entry.key.toLowerCase());
      if (first) duplicates.set(entry, first);
      else defined.set(entry.key.toLowerCase(), { path, from: entry.from });
    }
    for (const citation of file.citations) cited.add(citation.key);
    for (const gp of file.graphicsPaths) graphicsPaths.add(gp);
    if (includeCommands) {
      for (const command of file.commands) commands.add(command);
      for (const pkg of file.packages)
        if (Object.hasOwn(catalog, pkg))
          for (const command of catalog[pkg] ?? []) commands.add(command);
    }
  }

  const sortedKeys = [...keys].sort();
  const indexOf = (path: string) => {
    const file = files.get(path);
    if (!file) return new LineIndex("");
    let index = fileLineIndexes.get(file);
    if (!index) {
      index = new LineIndex(file.text);
      fileLineIndexes.set(file, index);
    }
    return index;
  };
  const suggestions = new Map<string, string[]>();
  for (const [path, file] of files) {
    function report(
      symbol: SymbolAt,
      code: ProjectDiagnosticCode,
      message: string,
      severity: "warning" | "info" = "warning",
      extra: Pick<Diagnostic, "fixes" | "data"> = {},
    ) {
      problems.push({
        source: "project",
        code,
        severity,
        message,
        path,
        ...rangeOf(indexOf(path), symbol.from, symbol.to),
        ...extra,
      });
    }
    for (const symbol of file.references)
      if (!labels.has(symbol.key))
        report(symbol, "undefined-label", `Undefined label “${symbol.key}”`);
    for (const symbol of file.citations)
      if (symbol.key !== "*" && !keys.has(symbol.key)) {
        let similar = suggestions.get(symbol.key);
        if (!similar) {
          similar = similarKeys(symbol.key, sortedKeys);
          suggestions.set(symbol.key, similar);
        }
        const range = rangeOf(indexOf(path), symbol.from, symbol.to);
        report(
          symbol,
          "unknown-citation",
          `Unknown citation “${symbol.key}”`,
          "warning",
          {
            data: { key: symbol.key },
            // Each is a guess at a typo, so none is safe.
            ...(similar.length && {
              fixes: similar.map((suggestion) => ({
                title: `Use “${suggestion}”`,
                edits: [{ ...range, text: suggestion }],
              })),
            }),
          },
        );
      }
    for (const symbol of file.bibliography) {
      const first = duplicates.get(symbol);
      if (first)
        report(
          symbol,
          "duplicate-bib-key",
          `Duplicate bibliography key “${symbol.key}” (first defined in ${first.path}, line ${indexOf(first.path).position(first.from).line})`,
        );
      else if (!cited.has("*") && !cited.has(symbol.key))
        report(
          symbol,
          "unused-bib-entry",
          `Unused bibliography entry “${symbol.key}”`,
          "info",
        );
    }
    for (const symbol of file.includes) {
      if (/[#\\{}]/.test(symbol.key)) continue; // TeX can expand dynamic paths.
      const directory = path.slice(0, path.lastIndexOf("/") + 1);
      const candidates = new Set<string>([
        normalizeRelativePath(symbol.key),
        normalizeRelativePath(directory + symbol.key),
      ]);
      if (symbol.command === "includegraphics") {
        for (const gp of graphicsPaths) {
          candidates.add(normalizeRelativePath(gp + symbol.key));
          if (directory)
            candidates.add(normalizeRelativePath(directory + gp + symbol.key));
        }
      }
      let found = false;
      for (const candidate of candidates) {
        if (available.has(candidate)) {
          found = true;
          if (symbol.command === "includegraphics")
            referencedAssets.add(candidate);
        }
        const matches = byExtensionless.get(candidate);
        if (matches) {
          found = true;
          if (symbol.command === "includegraphics")
            for (const matched of matches) referencedAssets.add(matched);
        }
      }
      if (!found)
        report(
          symbol,
          "missing-file",
          `Project file “${symbol.key}” was not found`,
        );
    }
  }

  if (paths.some((projectPath) => texFile.test(projectPath))) {
    for (const assetPath of [...paths].sort()) {
      if (
        unusedImageAssetExtension.test(assetPath) &&
        !referencedAssets.has(assetPath)
      ) {
        problems.push({
          source: "project",
          code: "unused-image" satisfies ProjectDiagnosticCode,
          severity: "info",
          message: `Unused image “${assetPath}”`,
          path: assetPath,
          line: 1,
        });
      }
    }
  }

  return {
    labels: [...labels].sort(),
    citations: sortedKeys,
    commands: [...commands].sort(),
    problems,
  };
}

export type TextDelta = {
  from: number;
  to: number;
  insert: string;
};

export type AnalyzeRequest = {
  revision: number;
  paths: string[];
  /** The file the outline starts from. */
  main?: string;
  updates: Array<[path: string, text: string]>;
  /** Incremental UTF-16 change deltas for files the worker already holds. */
  deltas?: Array<[path: string, changes: TextDelta[]]>;
};
export type AnalyzeResponse = {
  revision: number;
  analysis: LatexAnalysis;
  /** Every LaTeX file's lint problems, as the editor's live linter finds them. */
  outline: OutlineEntry[];
};
