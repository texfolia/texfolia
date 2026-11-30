import { hintFor } from "./hints.js";

export type LatexLogSeverity = "error" | "warning" | "info";

export type LatexLogKind =
  | "error"
  | "warning"
  | "bad-box"
  | "missing-file"
  | "missing-package"
  | "missing-font"
  | "missing-character"
  | "undefined-reference"
  | "undefined-citation";

/** The program whose message it is. */
export type LatexLogSource = "tex" | "bibtex" | "biber";

export type LatexLogDiagnostic = {
  severity: LatexLogSeverity;
  kind: LatexLogKind;
  source: LatexLogSource;
  /** The message on one line, with continuation lines joined. */
  message: string;
  /**
   * The file the message is about: the result of `resolvePath`, or the path
   * as the log prints it when there's no resolver. Undefined when the
   * resolver rejects the file, or the log doesn't say.
   */
  path?: string;
  /** 1-based line in `path`. */
  line?: number;
  /** The last line of a range, such as a bad box's paragraph. */
  endLine?: number;
  /** The package or class that reported the message. */
  package?: string;
  /** For missing files, packages and fonts: the name TeX looked for. */
  missing?: string;
  /** For TeX errors: the source text up to where TeX stopped reading. */
  context?: string;
  /** A plain-language explanation, when `hints` is set. */
  hint?: string;
};

export type ParseLatexLogOptions = {
  /**
   * Maps a path as the log prints it to the caller's own name for it, or
   * undefined for files the caller doesn't know about (such as installed
   * packages). Their messages keep no path. Without a resolver, paths are
   * reported as printed, without quotes or a leading `./`.
   */
  resolvePath?: (path: string) => string | undefined;
  /**
   * The path for messages whose file the log doesn't show, such as when the
   * start of the log is cut off. It isn't passed to `resolvePath`.
   */
  mainFile?: string;
  /**
   * The column at which TeX wrapped the log's lines (its `max_print_line`,
   * 79 by default). By default, 79 unless some line is longer, which means the
   * log wasn't wrapped. `false` turns unwrapping off.
   */
  lineWidth?: number | false;
  /** Adds plain-language hints for common messages. */
  hints?: boolean;
};

const DEFAULT_LINE_WIDTH = 79;

const encoder = new TextEncoder();

/** Lines that start a message, so never continue a wrapped line. */
const startsEntry =
  /^(?:l\.\d+ |! |(?:LaTeX|Package \S+|Class \S+) (?:Warning|Error|Info):|(?:Over|Under)full \\[hv]box )/;

/** Columns in a line, counted as bytes (pdfTeX) and as characters (XeTeX). */
function columns(line: string) {
  return [line.length, encoder.encode(line).length, [...line].length];
}

/**
 * Joins the lines TeX broke at `width` columns. LuaTeX breaks some lines one
 * column later. A message that ends exactly at the width is followed by an
 * empty line, which joining removes.
 */
function unwrap(lines: readonly string[], width: number) {
  const full = (line: string, next: string | undefined) =>
    next !== undefined &&
    line.length >= width / 4 &&
    columns(line).some((count) => count === width || count === width + 1) &&
    // An error's context lines fill the width too, and end with "..." when
    // TeX shortens them.
    !line.endsWith("...") &&
    !startsEntry.test(next);
  const result: string[] = [];
  let buffer: string | undefined;
  for (const [index, line] of lines.entries()) {
    buffer = buffer === undefined ? line : buffer + line;
    if (!full(line, lines[index + 1])) {
      result.push(buffer);
      buffer = undefined;
    }
  }
  if (buffer !== undefined) result.push(buffer);
  return result;
}

const extension = /\.[A-Za-z][\w-]*$/;

/** Whether text after "(" or before ":<line>:" names a file. */
function looksLikePath(text: string) {
  if (!text) return false;
  if (/^(?:\.{1,2}\/|\/|~\/|[A-Za-z]:[\\/])/.test(text)) return true;
  return !/\s/.test(text) && extension.test(text) && !/^\d/.test(text);
}

function unquote(path: string) {
  return path.replace(/^"(.*)"$/, "$1").replace(/^(?:\.\/)+/, "");
}

// Auxiliary files TeX reads only when they exist; their absence is normal.
const optionalFiles =
  /\.(?:aux|toc|lof|lot|bbl|out|nav|snm|vrb|ind|gls|glo|acr|nls|brf|loa|lol|thm|xdy|run\.xml|bcf)$/i;

const fileLineError =
  /^(?:(error|warning):\s*)?("[^"]+"|[^:"]+?|[A-Za-z]:[^:"]+?):(\d+):(?:\d+:)?\s+(.*)$/;
const texError = /^! (.*)$/;
const contextLine = /^l\.(\d+)(?:\s(.*))?$/;
const warningHeader =
  /^(LaTeX|LaTeX Font|LaTeX3|LaTeX NFSS|Package (\S+)|Class (\S+)|Module (\S+)|pdfTeX|XeTeX|LuaTeX|luaotfload) (?:[Ww]arning)(?: \([^)]*\))?:\s*(.*)$/;
const badBox =
  /^(Over|Under)full \\[hv]box \([^)]*\)(?: in paragraph at lines (\d+)--(\d+)| in alignment at lines (\d+)--(\d+)| detected at line (\d+)| has occurred while \\output is active)?/;
const missingCharacter = /^Missing character: (.*)$/;
const noFile = /^No file (.+)\.$/;
const bibtexError = /^(.*?)---(?:line (\d+) of file|while reading file) (.+)$/;
const bibtexWarning = /^Warning--(.*)$/;
const bibtexLocation = /^--line (\d+) of file (.+)$/;
const bibtexFatal =
  /^(?:I couldn't open (?:database |style |auxiliary )?file|I found no \\(?:bibdata|bibstyle|citation)|Illegal, another \\bib(?:data|style) command)/;
const biberMessage = /^(?:\[\d+\] [^>]*> )?(WARN|ERROR) - (.*)$/;

function lineFromText(text: string) {
  const match =
    /(?:on input line|on line|at lines?|line) (\d+)(?:--(\d+))?/.exec(text);
  if (!match) return {};
  return {
    line: Number(match[1]),
    endLine: match[2] ? Number(match[2]) : undefined,
  };
}

/** The kind of a message, and what it says is missing. */
function classify(
  message: string,
  fallback: "error" | "warning",
): { kind: LatexLogKind; missing?: string } {
  const file =
    /File [`'"]([^'"]+)' not found/.exec(message) ??
    /I can't find file [`'"]([^'"]+)'/.exec(message) ??
    /^No file (.+)\.$/.exec(message) ??
    /I couldn't open (?:database |style |auxiliary )?file (\S+)/.exec(message);
  if (file?.[1]) {
    const missing = file[1];
    return {
      kind: /\.(?:sty|cls)$/.test(missing) ? "missing-package" : "missing-file",
      missing,
    };
  }
  const font =
    /The font "([^"]+)" cannot be found/.exec(message) ??
    /Font \\?[^=\s]+=(?:name:|file:)?([^:;\s]+).*? not loadable/.exec(message);
  if (font) return { kind: "missing-font", missing: font[1] };
  if (message.startsWith("Missing character:"))
    return { kind: "missing-character" };
  if (
    /Citation [`'"].*' (?:on page \S+ )?undefined|didn't find a database entry|There were undefined citations/.test(
      message,
    )
  )
    return { kind: "undefined-citation" };
  if (
    /Reference [`'"].*' (?:on page \S+ )?undefined|There were undefined references/.test(
      message,
    )
  )
    return { kind: "undefined-reference" };
  return { kind: fallback };
}

/** Collapses runs of whitespace left by continuation lines. */
function tidy(message: string) {
  return message.replace(/\s+/g, " ").trim();
}

/**
 * Parses a TeX transcript (`.log`), with any BibTeX or Biber output (`.blg`
 * or console) mixed in, into diagnostics. Handles pdfLaTeX, XeLaTeX and
 * LuaLaTeX, wrapped or not, with or without `-file-line-error`.
 */
export function parseLatexLog(
  log: string,
  options: ParseLatexLogOptions = {},
): LatexLogDiagnostic[] {
  let lines = log.split(/\r?\n/);
  const width =
    options.lineWidth === undefined
      ? lines.some(
          (line) =>
            line.length > DEFAULT_LINE_WIDTH + 1 &&
            // TeX writes its banner and latexmk its messages unwrapped.
            !/^(?:This is |Latexmk|Rule ')/.test(line) &&
            columns(line).every((count) => count > DEFAULT_LINE_WIDTH + 1),
        )
        ? undefined
        : DEFAULT_LINE_WIDTH
      : options.lineWidth || undefined;
  if (width) lines = unwrap(lines, width);

  const resolve = (raw: string) => {
    const path = unquote(raw);
    return options.resolvePath ? options.resolvePath(path) : path;
  };

  // Files TeX has open, innermost last. Parentheses that don't open a file
  // are kept as null so their ")" doesn't close one.
  const stack: Array<string | null> = [];
  const resolved = new Map<string, string | undefined>();
  function currentPath() {
    for (let index = stack.length - 1; index >= 0; index--) {
      const raw = stack[index];
      if (raw == null) continue;
      if (!resolved.has(raw)) resolved.set(raw, resolve(raw));
      return resolved.get(raw);
    }
    return options.mainFile;
  }
  function track(line: string) {
    for (const token of line.matchAll(/\((?:("[^"]*")|([^()\s"]*))|\)/g)) {
      if (token[0] === ")") stack.pop();
      else {
        const name = token[1] ?? token[2] ?? "";
        stack.push(looksLikePath(name) ? name : null);
      }
    }
  }

  const results = new Map<string, LatexLogDiagnostic>();
  function add(diagnostic: LatexLogDiagnostic) {
    const { line } = diagnostic;
    if (line !== undefined && (!Number.isSafeInteger(line) || line < 1))
      delete diagnostic.line;
    for (const key of Object.keys(diagnostic) as Array<
      keyof LatexLogDiagnostic
    >)
      if (diagnostic[key] === undefined) delete diagnostic[key];
    if (options.hints) {
      const hint = hintFor(diagnostic.message);
      if (hint) diagnostic.hint = hint;
    }
    const key = JSON.stringify([
      diagnostic.path,
      diagnostic.line,
      diagnostic.severity,
      diagnostic.message.replace(/\.$/, ""),
    ]);
    const existing = results.get(key);
    if (!existing) results.set(key, diagnostic);
    // Prefer the copy with TeX's source context.
    else if (!existing.context && diagnostic.context)
      existing.context = diagnostic.context;
  }

  /**
   * Lines that continue a message: "(name)" followed by spaces for packages,
   * classes and fonts, or an indent for LaTeX's own messages.
   */
  function continuation(start: number, name: string | undefined) {
    const prefix = name
      ? new RegExp(`^\\(${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)\\s+`)
      : undefined;
    const parts: string[] = [];
    let index = start;
    for (; index < lines.length && parts.length < 20; index++) {
      const line = lines[index]!;
      const match = prefix?.exec(line);
      if (match) parts.push(line.slice(match[0].length));
      else if (/^ {4,}\S/.test(line) && !/^\s*l\.\d/.test(line))
        parts.push(line);
      else break;
    }
    return { text: parts.join(" "), end: index };
  }

  /** A TeX error's first line, in either format. */
  function errorStart(line: string) {
    const located = fileLineError.exec(line);
    if (located && looksLikePath(located[2]!)) {
      const [, kind, file, number, message] = located;
      return {
        message: message!,
        file: file!,
        line: Number(number),
        severity:
          kind === "warning" ? ("warning" as const) : ("error" as const),
      };
    }
    const error = texError.exec(line);
    if (error) return { message: error[1]!.trim(), severity: "error" as const };
  }

  /**
   * A TeX error's source line: the "l.<n>" line after it, before the next
   * message. `end` is the index of the line after the context, or of the
   * next error when there's no context.
   */
  function errorContext(start: number): {
    line?: number;
    context?: string;
    end: number;
  } {
    let index = start;
    for (; index < lines.length && index < start + 40; index++) {
      const line = lines[index]!;
      const match = contextLine.exec(line);
      if (match) {
        // TeX splits the source line where it stopped reading. The rest is
        // on the next line, indented to where the first ends.
        const before = match[2] ?? "";
        const next = lines[index + 1] ?? "";
        const after = /^ *$/.test(next.slice(0, line.length))
          ? next.slice(line.length)
          : next.trimStart();
        return {
          line: Number(match[1]),
          context:
            `${before}${after}`.replace(/\^\^M$/, "").trim() || undefined,
          end: index + 2,
        };
      }
      if (errorStart(line) || warningHeader.test(line)) {
        const stop = errorStart(line);
        // A missing file's error has no context; the emergency stop that
        // follows it has.
        if (stop && /^Emergency stop\.?$/.test(stop.message)) {
          const { line: stopLine } = stop.line
            ? { line: stop.line }
            : errorContext(index + 1);
          return { line: stopLine, end: index };
        }
        return { end: index };
      }
    }
    return { end: skipTexContext(start) };
  }

  /** Skips TeX's context lines ("<argument> ...", macro expansions). */
  function skipTexContext(start: number) {
    let index = start;
    while (index < lines.length && /^(?:<[^>]*>|\\\S|\s*$)/.test(lines[index]!))
      index++;
    return index;
  }

  /** Adds the TeX error starting at `index`; returns the index after it. */
  function texErrorAt(
    index: number,
    start: NonNullable<ReturnType<typeof errorStart>>,
  ) {
    const packageName =
      /^(?:Fatal )?(?:Package|Class|Module) (\S+) Error:/.exec(
        start.message,
      )?.[1];
    const more = continuation(index + 1, packageName ?? "LaTeX");
    const context = errorContext(more.end);
    // pdfTeX's and LuaTeX's closing remark isn't a problem of its own.
    if (start.message.startsWith("==>")) return context.end;
    const text = tidy(`${start.message} ${more.text}`);
    const { kind, missing } = classify(text, start.severity);
    add({
      severity: start.severity,
      kind,
      source: "tex",
      message: text,
      path: start.file === undefined ? currentPath() : resolve(start.file),
      line: start.line ?? context.line,
      package: packageName,
      missing,
      context: context.context,
    });
    // Context lines hold document text, whose parentheses aren't files.
    return Math.max(context.end, more.end);
  }

  // The .bib file Biber is reading, for errors that name a temporary copy.
  let bibSource: string | undefined;
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;

    const error = errorStart(line);
    if (error) {
      index = texErrorAt(index, error);
      continue;
    }

    if (/^Runaway (?:argument|definition|preamble|text)\?/.test(line)) {
      // The next line is document text.
      index += 2;
      continue;
    }

    const warning = warningHeader.exec(line);
    if (warning) {
      const [, , packageName, className, moduleName] = warning;
      const owner = packageName ?? className ?? moduleName;
      const name =
        owner ?? (warning[1] === "LaTeX Font" ? "Font" : warning[1]!);
      const more = continuation(index + 1, name);
      const message = tidy(`${line} ${more.text}`);
      const { kind, missing } = classify(message, "warning");
      add({
        severity: "warning",
        kind,
        source: "tex",
        message,
        path: currentPath(),
        ...lineFromText(message),
        package: owner,
        missing,
      });
      index = more.end;
      continue;
    }

    const box = badBox.exec(line);
    if (box) {
      const start = box[2] ?? box[4] ?? box[6];
      const end = box[3] ?? box[5];
      add({
        severity: box[1] === "Over" ? "warning" : "info",
        kind: "bad-box",
        source: "tex",
        message: tidy(box[0]),
        path: currentPath(),
        line: start ? Number(start) : undefined,
        endLine: end && end !== start ? Number(end) : undefined,
      });
      // The box's contents, which end at a blank line, are document text.
      index++;
      for (
        let skipped = 0;
        index < lines.length && lines[index]!.trim() !== "" && skipped < 200;
        skipped++
      )
        index++;
      continue;
    }

    const character = missingCharacter.exec(line);
    if (character) {
      add({
        severity: "warning",
        kind: "missing-character",
        source: "tex",
        message: line.trim(),
        path: currentPath(),
      });
      index++;
      continue;
    }

    const absent = noFile.exec(line);
    if (absent) {
      if (!optionalFiles.test(absent[1]!))
        add({
          severity: "warning",
          kind: "missing-file",
          source: "tex",
          message: line.trim(),
          path: currentPath(),
          missing: absent[1],
        });
      index++;
      continue;
    }

    const bibError = bibtexError.exec(line);
    if (bibError) {
      const [, message, number, file] = bibError;
      // Some messages are on the line above, such as "Repeated entry".
      const text = tidy(message || lines[index - 1] || "");
      add({
        severity: "error",
        kind: "error",
        source: "bibtex",
        message: text,
        path: resolve(file!),
        line: number ? Number(number) : undefined,
      });
      index++;
      // The entry's text, quoted as " : ...", and BibTeX's notes about it.
      while (
        index < lines.length &&
        /^(?: : |\(Error may have been on previous line\)|I'm skipping whatever remains)/.test(
          lines[index]!,
        )
      )
        index++;
      continue;
    }

    const bibWarning = bibtexWarning.exec(line);
    if (bibWarning) {
      const where = bibtexLocation.exec(lines[index + 1] ?? "");
      const message = tidy(bibWarning[1]!);
      add({
        severity: "warning",
        kind: classify(message, "warning").kind,
        source: "bibtex",
        message,
        path: where ? resolve(where[2]!) : undefined,
        line: where ? Number(where[1]) : undefined,
      });
      index += where ? 2 : 1;
      continue;
    }

    if (bibtexFatal.test(line)) {
      const message = tidy(line);
      const { missing } = classify(message, "error");
      add({
        severity: "error",
        kind: missing ? "missing-file" : "error",
        source: "bibtex",
        message,
        missing,
      });
      index++;
      continue;
    }

    const biberSource =
      /^(?:\[\d+\] [^>]*> )?INFO - (?:Found BibTeX data source|Looking for bibtex file) '([^']+)'/.exec(
        line,
      );
    if (biberSource) {
      bibSource = biberSource[1];
      index++;
      continue;
    }

    const biber = biberMessage.exec(line);
    if (biber) {
      let message = tidy(biber[2]!);
      const subsystem = /BibTeX subsystem: (.+?), line (\d+), /.exec(message);
      let file = subsystem?.[1];
      if (file) {
        // Biber parses a converted copy of the data source in a temporary
        // folder; older versions name it <file>_<n>.utf8.
        const original = /([^/]+\.bib)_\d+\.utf8$/.exec(file)?.[1] ?? bibSource;
        if (original) message = message.replace(file, original);
        file = original;
      } else
        file = /(?:in file|Entry '[^']*' \() ?'?([^'()]+\.bib)'?/.exec(
          message,
        )?.[1];
      const severity = biber[1] === "ERROR" ? "error" : "warning";
      add({
        severity,
        kind: classify(message, severity).kind,
        source: "biber",
        message,
        path: file ? resolve(file) : undefined,
        line: subsystem ? Number(subsystem[2]) : undefined,
      });
      index++;
      continue;
    }

    // latexmk's own messages aren't part of the transcript.
    if (!/^(?:Latexmk|Rule '|Collected error summary)/.test(line)) track(line);
    index++;
  }
  return [...results.values()];
}
