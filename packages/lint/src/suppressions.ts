import type { Diagnostic } from "@texfolia/latex";

import type { LintDocument } from "./document.js";
import type { LintProblem, OffsetEdit } from "./rule.js";

/**
 * A `% texfolia-ignore` comment:
 *
 * - `% texfolia-ignore codes` on its own line covers the next line; after
 *   code on a line, it covers that line.
 * - `% texfolia-ignore-file codes` covers the whole file.
 * - `% texfolia-ignore-start codes` … `% texfolia-ignore-end` covers the lines
 *   between them, or up to the end of the file without an end.
 *
 * Codes are separated by spaces or commas; none means every rule. Text after
 * a colon is the reason, for readers: `% texfolia-ignore ellipsis: a quote`.
 */
type Suppression = {
  from: number;
  to: number;
  kind: "line" | "file" | "start" | "end";
  /** The rules it names; empty for all of them. */
  codes: string[];
  /** The comment up to the codes, and from the reason on. */
  head: string;
  reason: string;
  first: number;
  last: number;
  /** The comment line, and whether it holds nothing else. */
  line: number;
  ownLine: boolean;
  used: Set<string>;
  usedAny: boolean;
  end?: Suppression;
};

const PATTERN =
  /^(%+[ \t]*texfolia-ignore(?:-(file|start|end))?)(?=[\s,:]|$)([^:]*)(:.*)?$/;

export function findSuppressions(document: LintDocument): Suppression[] {
  const { text, index } = document;
  const suppressions: Suppression[] = [];
  const open: Suppression[] = [];
  for (const comment of document.comments) {
    // Leave out a "\r" before the line break, so edits keep it.
    const body = text.slice(comment.from, comment.to).trimEnd();
    const { from } = comment;
    const to = from + body.length;
    const match = PATTERN.exec(body);
    if (!match) continue;
    const [, head, kind = "line", codes, reason = ""] = match as unknown as [
      string,
      string,
      Suppression["kind"] | undefined,
      string,
      string | undefined,
    ];
    const line = index.position(from).line;
    const ownLine = !text.slice(index.lineStart(line), from).trim();
    const suppression: Suppression = {
      from,
      to,
      kind,
      codes: codes.split(/[\s,]+/).filter(Boolean),
      head,
      reason,
      first: line,
      last: line,
      line,
      ownLine,
      used: new Set(),
      usedAny: false,
    };
    if (kind === "line" && ownLine)
      suppression.first = suppression.last = line + 1;
    if (kind === "file") {
      suppression.first = 1;
      suppression.last = Infinity;
    }
    if (kind === "start") {
      suppression.last = Infinity;
      open.push(suppression);
    }
    if (kind === "end") {
      const start = open.pop();
      if (start) {
        start.last = line;
        start.end = suppression;
      }
    }
    suppressions.push(suppression);
  }
  return suppressions;
}

/** The diagnostics no suppression covers; suppressions note what they covered. */
export function applySuppressions(
  suppressions: readonly Suppression[],
  diagnostics: readonly Diagnostic[],
): Diagnostic[] {
  if (!suppressions.length) return [...diagnostics];
  return diagnostics.filter((diagnostic) => {
    let suppressed = false;
    for (const suppression of suppressions) {
      if (suppression.kind === "end") continue;
      if (
        diagnostic.line < suppression.first ||
        diagnostic.line > suppression.last
      )
        continue;
      if (
        suppression.codes.length &&
        !suppression.codes.includes(diagnostic.code)
      )
        continue;
      suppression.usedAny = true;
      suppression.used.add(diagnostic.code);
      suppressed = true;
    }
    return !suppressed;
  });
}

/**
 * Problems for suppressions that covered nothing. Codes of rules that are off
 * aren't reported: another config may turn them on.
 */
export function unusedSuppressions(
  document: LintDocument,
  suppressions: readonly Suppression[],
  isRule: (code: string) => boolean,
  isOn: (code: string) => boolean,
): LintProblem[] {
  const problems: LintProblem[] = [];
  for (const suppression of suppressions) {
    if (suppression.kind === "end") continue;
    if (!suppression.codes.length) {
      if (!suppression.usedAny)
        problems.push({
          from: suppression.from,
          to: suppression.to,
          message: "This suppression covers no problems",
          fix: removal(document, suppression),
        });
      continue;
    }
    const unknown = suppression.codes.filter((code) => !isRule(code));
    const unused = suppression.codes.filter(
      (code) => isRule(code) && isOn(code) && !suppression.used.has(code),
    );
    if (!unknown.length && !unused.length) continue;
    const list = (codes: string[]) =>
      codes.map((code) => `“${code}”`).join(", ");
    const message = [
      ...(unknown.length ? [`No rule is named ${list(unknown)}`] : []),
      ...(unused.length
        ? [
            `${unknown.length ? "and" : "This suppression of"} ${list(unused)} covers no problems`,
          ]
        : []),
    ].join(" ");
    const kept = suppression.codes.filter(
      (code) => !unknown.includes(code) && !unused.includes(code),
    );
    problems.push({
      from: suppression.from,
      to: suppression.to,
      message,
      fix: kept.length
        ? {
            title: "Remove the codes that cover nothing",
            edits: [
              {
                from: suppression.from,
                to: suppression.to,
                text: `${suppression.head} ${kept.join(" ")}${suppression.reason}`,
              },
            ],
            safe: true,
          }
        : removal(document, suppression),
    });
  }
  return problems;
}

function removal(document: LintDocument, suppression: Suppression) {
  const edits = [remove(document, suppression)];
  if (suppression.end) edits.push(remove(document, suppression.end));
  return { title: "Remove the suppression", edits, safe: true };
}

/** An edit that deletes a comment, with its line when it's alone there. */
function remove(document: LintDocument, comment: Suppression): OffsetEdit {
  const { text, index } = document;
  if (!comment.ownLine) {
    let from = comment.from;
    while (from > 0 && /[ \t]/.test(text[from - 1]!)) from--;
    return { from, to: comment.to, text: "" };
  }
  if (comment.line < index.lines)
    return {
      from: index.lineStart(comment.line),
      to: index.lineStart(comment.line + 1),
      text: "",
    };
  const from =
    comment.line > 1
      ? index.lineEnd(comment.line - 1)
      : index.lineStart(comment.line);
  return { from, to: index.lineEnd(comment.line), text: "" };
}
