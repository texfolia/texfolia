import { type LintDocument, WORD } from "../document.js";
import type { Rule } from "../rule.js";

/** The whitespace before `offset`, unless it holds a blank line. */
function spaceBefore(text: string, offset: number): number | undefined {
  let start = offset;
  while (start > 0 && /[ \t\r\n]/.test(text[start - 1]!)) start--;
  if (start === offset) return undefined;
  return /\n[ \t\r]*\n/.test(text.slice(start, offset)) ? undefined : start;
}

/**
 * `whitespace` rewritten so a comment ends the line: `%` and the line break,
 * which keeps the source's layout and adds no space.
 */
function withoutSpace(whitespace: string): string {
  const lineBreak = whitespace.search(/\r?\n/);
  return lineBreak === -1 ? "" : `%${whitespace.slice(lineBreak)}`;
}

// Macros that print text and take no argument, so TeX swallows the space after
// them. Those that end in a letter in words (`\ss`, `\o`) are left out:
// `Stra\ss e` is written that way on purpose.
const SPACE_EATERS = new Set([
  "\\LaTeX",
  "\\LaTeXe",
  "\\TeX",
  "\\XeTeX",
  "\\XeLaTeX",
  "\\LuaTeX",
  "\\LuaLaTeX",
  "\\BibTeX",
  "\\pdfTeX",
  "\\pdfLaTeX",
  "\\ConTeXt",
  "\\today",
  "\\ldots",
  "\\dots",
  "\\textellipsis",
  "\\copyright",
  "\\textregistered",
  "\\texttrademark",
]);

export const commandSpace: Rule = {
  code: "command-space",
  category: "suspicious",
  level: "warning",
  fix: "safe",
  description:
    "Finds text macros such as \\LaTeX followed by a space, which TeX swallows (ChkTeX 1).",
  check(document, report) {
    for (const command of document.commands) {
      if (command.mode !== "text" || !SPACE_EATERS.has(command.name)) continue;
      if (command.args.length) continue;
      const after = document.text.slice(command.to, command.to + 40);
      if (!/^[ \t]*(?:\r?\n[ \t]*)?[\p{L}\p{N}]/u.test(after)) continue;
      if (!/^[ \t\r\n]/.test(after)) continue;
      report({
        from: command.from,
        to: command.to,
        message: `${command.name} swallows the space after it; write ${command.name}{} to keep it`,
        fix: {
          title: `Add {} after ${command.name}`,
          edits: [{ from: command.to, to: command.to, text: "{}" }],
          safe: true,
        },
      });
    }
  },
};

// References whose number should stay on the line with the word before it.
const REFERENCES = new Set([
  "\\ref",
  "\\eqref",
  "\\pageref",
  "\\vref",
  "\\cite",
  "\\citep",
  "\\parencite",
]);

export const nonbreakingSpace: Rule = {
  code: "nonbreaking-space",
  category: "style",
  level: "warning",
  fix: "safe",
  description:
    "Finds a plain space before \\ref, \\eqref, \\pageref or \\cite, where ~ keeps the reference with its word (ChkTeX 2, lacheck).",
  check(document, report) {
    for (const command of document.commands) {
      if (command.mode !== "text" || !REFERENCES.has(command.name)) continue;
      const start = spaceBefore(document.text, command.from);
      if (start === undefined || !WORD.test(document.prose[start - 1] ?? ""))
        continue;
      report({
        from: start,
        to: command.to,
        message: `Use ~ before ${command.name} so a line break can't separate it from the word before`,
        fix: {
          title: "Use ~",
          edits: [{ from: start, to: command.from, text: "~" }],
          safe: true,
        },
      });
    }
  },
};

const FOOTNOTES = new Set(["\\footnote", "\\footnotemark"]);

export const footnoteSpace: Rule = {
  code: "footnote-space",
  category: "style",
  level: "warning",
  fix: "safe",
  description:
    "Finds a space before \\footnote, which shows up between the word and the footnote mark (ChkTeX 42, lacheck).",
  check(document, report) {
    for (const command of document.commands) {
      if (command.mode !== "text" || !FOOTNOTES.has(command.name)) continue;
      const start = spaceBefore(document.text, command.from);
      const before = document.prose[(start ?? 0) - 1];
      if (start === undefined || !before || before === "\0") continue;
      if (/\s/.test(before)) continue;
      report({
        from: start,
        to: command.from,
        message: `Remove the space before ${command.name}; it shows up before the footnote mark`,
        fix: {
          title: "Remove the space",
          edits: [
            {
              from: start,
              to: command.from,
              text: withoutSpace(document.text.slice(start, command.from)),
            },
          ],
          safe: true,
        },
      });
    }
  },
};

function* matches(document: LintDocument, pattern: RegExp) {
  pattern.lastIndex = 0;
  for (const match of document.prose.matchAll(pattern)) yield match;
}

export const ellipsis: Rule = {
  code: "ellipsis",
  category: "style",
  level: "warning",
  fix: "safe",
  description:
    "Finds ... typed as three periods, which are spaced too tightly; \\dots spaces them (ChkTeX 11, lacheck).",
  check(document, report) {
    for (const match of matches(document, /(?<!\.)\.\.\.(?!\.)/g)) {
      const from = match.index;
      const to = from + 3;
      const next = document.text[to] ?? "";
      // `\dots` swallows the space after it, and runs into a following letter.
      const text = /[\p{L}\p{N}\s]/u.test(next) ? "\\dots{}" : "\\dots";
      report({
        from,
        to,
        message:
          "Use \\dots for an ellipsis; three periods are spaced too tightly",
        fix: { title: "Use \\dots", edits: [{ from, to, text }], safe: true },
      });
    }
  },
};

export const abbreviationSpacing: Rule = {
  code: "abbreviation-spacing",
  category: "style",
  level: "warning",
  fix: "safe",
  description:
    'Finds abbreviations such as "e.g." followed by a plain space, which TeX stretches like the end of a sentence (ChkTeX 12, lacheck).',
  check(document, report) {
    if (document.frenchSpacing) return;
    const pattern =
      /(?<![\p{L}\p{N}.])(e\.g|i\.e|cf|vs|viz|resp|et al|etc)\.([ \t]+|[ \t]*\r?\n[ \t]*)(?=[\p{L}\p{N}(])/gu;
    for (const match of matches(document, pattern)) {
      const [, abbreviation, space] = match as unknown as [
        string,
        string,
        string,
      ];
      const end = match.index + match[0].length;
      // "etc." and "et al." often end a sentence; only a lowercase word after
      // them shows the sentence goes on.
      if (
        (abbreviation === "etc" || abbreviation === "et al") &&
        !/[\p{Ll}\p{N}(]/u.test(document.text[end]!)
      )
        continue;
      const spaceFrom = end - space.length;
      const lineBreak = space.search(/\r?\n/);
      report({
        from: match.index,
        to: end,
        message: `Write "${abbreviation}.\\ " so the space after it isn't stretched like the end of a sentence`,
        fix: {
          title: "Use \\ for the space",
          edits: [
            {
              from: spaceFrom,
              to: end,
              text: lineBreak === -1 ? "\\ " : `\\${space.slice(lineBreak)}`,
            },
          ],
          safe: true,
        },
      });
    }
  },
};

export const spaceBeforePunctuation: Rule = {
  code: "space-before-punctuation",
  category: "style",
  level: "warning",
  fix: "safe",
  description:
    "Finds a space before a comma or period (ChkTeX 26). Other marks are left alone: French typography spaces them.",
  check(document, report) {
    const pattern = /(?<=[\p{L}\p{N}])[ \t]+(?=[,.](?![.\p{N}]))/gu;
    for (const match of matches(document, pattern)) {
      const from = match.index;
      const to = from + match[0].length;
      const mark = document.text[to]!;
      report({
        from,
        to,
        message: `Remove the space before “${mark}”`,
        fix: {
          title: "Remove the space",
          edits: [{ from, to, text: "" }],
          safe: true,
        },
      });
    }
  },
};

export const spaceAroundTie: Rule = {
  code: "space-around-tie",
  category: "style",
  level: "warning",
  fix: "safe",
  description:
    "Finds a space next to ~, which makes a double space (ChkTeX 39, lacheck).",
  check(document, report) {
    for (const match of matches(document, /[ \t]+~|~[ \t]+/g)) {
      const from = match.index + (match[0].startsWith("~") ? 1 : 0);
      const to = from + match[0].length - 1;
      report({
        from,
        to,
        message:
          "Remove the space next to ~; together they make a double space",
        fix: {
          title: "Remove the space",
          edits: [{ from, to, text: "" }],
          safe: true,
        },
      });
    }
  },
};

export const straightDoubleQuotes: Rule = {
  code: "straight-double-quotes",
  category: "style",
  level: "warning",
  fix: "unsafe",
  description:
    'Finds "text" in straight double quotes, which TeX prints as two closing quotes (ChkTeX 18). The fix is unsafe: babel uses " for shorthands.',
  check(document, report) {
    const pattern =
      /(?<=^|[\s([\0])"(?=[^\s"\0])[^"\n\0]*?[^\s"\0]"(?=$|[\s.,;:!?)\]\0])/gmu;
    for (const match of matches(document, pattern)) {
      const from = match.index;
      const to = from + match[0].length;
      report({
        from,
        to,
        message:
          "Use `` and '' for quotation marks; \" prints a closing quote at both ends",
        fix: {
          title: "Use `` and ''",
          edits: [
            { from, to: from + 1, text: "``" },
            { from: to - 1, to, text: "''" },
          ],
          safe: false,
        },
      });
    }
  },
};

export const openingQuote: Rule = {
  code: "opening-quote",
  category: "style",
  level: "warning",
  fix: "unsafe",
  description:
    "Finds a quotation opened with ' or '', which prints a closing quote (ChkTeX 32, lacheck). The fix is unsafe: the mark may be an apostrophe, as in 'tis.",
  check(document, report) {
    const pattern =
      /(?<=^|[\s([\0])('{1,2})(?=\p{L})[^'\n\0]*?[\p{L}\p{N}.,!?]\1(?=$|[\s.,;:!?)\]\0])/gmu;
    for (const match of matches(document, pattern)) {
      const quote = match[1]!;
      const from = match.index;
      const to = from + quote.length;
      const opening = "`".repeat(quote.length);
      report({
        from,
        to,
        message: `Open the quotation with ${opening}; ${quote} prints a closing quote`,
        fix: {
          title: `Use ${opening}`,
          edits: [{ from, to, text: opening }],
          safe: false,
        },
      });
    }
  },
};

export const numberRangeDash: Rule = {
  code: "number-range-dash",
  category: "pedantic",
  level: "off",
  fix: "unsafe",
  description:
    "Finds number ranges such as 10-20 written with a hyphen instead of an en dash, -- (ChkTeX 8). Off by default: a hyphen between numbers is sometimes right.",
  check(document, report) {
    const pattern =
      /(?<![\p{L}\p{N}.\-\0])\p{N}+-\p{N}+(?![\p{L}\p{N}.\-\0])/gu;
    for (const match of matches(document, pattern)) {
      const from = match.index + match[0].indexOf("-");
      report({
        from,
        to: from + 1,
        message: "Use -- for a range of numbers; - is a hyphen",
        fix: {
          title: "Use --",
          edits: [{ from, to: from + 1, text: "--" }],
          safe: false,
        },
      });
    }
  },
};
