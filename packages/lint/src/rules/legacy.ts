import type { Rule } from "../rule.js";

// The two-letter font switches of LaTeX 2.09, with their LaTeX 2e
// declarations in text and commands in math.
const OLD_FONTS: Record<string, { text: string; math?: string }> = {
  "\\bf": { text: "\\bfseries", math: "\\mathbf" },
  "\\it": { text: "\\itshape", math: "\\mathit" },
  "\\rm": { text: "\\rmfamily", math: "\\mathrm" },
  "\\sf": { text: "\\sffamily", math: "\\mathsf" },
  "\\tt": { text: "\\ttfamily", math: "\\mathtt" },
  "\\sl": { text: "\\slshape" },
  "\\sc": { text: "\\scshape" },
};

// Font declarations, which change the font up to the end of the group, with
// the commands that take the text as an argument instead.
const DECLARATIONS: Record<string, string> = {
  "\\bfseries": "\\textbf",
  "\\mdseries": "\\textmd",
  "\\itshape": "\\textit",
  "\\slshape": "\\textsl",
  "\\scshape": "\\textsc",
  "\\upshape": "\\textup",
  "\\rmfamily": "\\textrm",
  "\\sffamily": "\\textsf",
  "\\ttfamily": "\\texttt",
  "\\normalfont": "\\textnormal",
  "\\em": "\\emph",
  "\\bf": "\\textbf",
  "\\it": "\\textit",
  "\\rm": "\\textrm",
  "\\sf": "\\textsf",
  "\\tt": "\\texttt",
  "\\sl": "\\textsl",
  "\\sc": "\\textsc",
};

/** Whether a command's first argument is a `{…}` group right after it. */
function hasBracedArgument(command: {
  to: number;
  args: { name: string; from: number }[];
}) {
  const first = command.args[0];
  return first?.name === "BracedGroup" && first.from === command.to;
}

export const fontDeclarationArgument: Rule = {
  code: "font-declaration-argument",
  category: "suspicious",
  level: "warning",
  fix: "unsafe",
  description:
    "Finds font declarations such as \\bfseries{…} or \\em{…} used like commands; they change the font up to the end of the enclosing group, not just the braces (lacheck). The fix is unsafe: it changes how far the font reaches.",
  check(document, report) {
    for (const command of document.commands) {
      if (command.mode !== "text") continue;
      const replacement = DECLARATIONS[command.name];
      if (!replacement || !hasBracedArgument(command)) continue;
      report({
        from: command.from,
        to: command.to,
        message: `${command.name} doesn't take an argument; it changes the font up to the end of the group. Use ${replacement}{…}`,
        fix: {
          title: `Use ${replacement}`,
          edits: [{ from: command.from, to: command.to, text: replacement }],
          safe: false,
        },
      });
    }
  },
};

export const deprecatedFontCommand: Rule = {
  code: "deprecated-font-command",
  category: "deprecated",
  level: "warning",
  fix: "unsafe",
  description:
    "Finds the LaTeX 2.09 font switches \\bf, \\it, \\rm, \\sf, \\tt, \\sl and \\sc (l2tabu). The fix is unsafe: the old switches reset the rest of the font and the new ones don't, so {\\bf\\it x} becomes bold italic.",
  check(document, report) {
    for (const command of document.commands) {
      const modern = OLD_FONTS[command.name];
      if (!modern || command.mode === "skip" || command.mode === "math-text")
        continue;
      // `\bf{…}` is reported by font-declaration-argument.
      if (command.mode === "text" && hasBracedArgument(command)) continue;
      if (command.mode === "math") {
        report({
          from: command.from,
          to: command.to,
          message: modern.math
            ? `${command.name} is obsolete; use ${modern.math}{…} in math`
            : `${command.name} is obsolete and has no math equivalent`,
        });
        continue;
      }
      report({
        from: command.from,
        to: command.to,
        message: `${command.name} is obsolete; use ${modern.text}, or ${DECLARATIONS[command.name]}{…}`,
        fix: {
          title: `Use ${modern.text}`,
          edits: [{ from: command.from, to: command.to, text: modern.text }],
          safe: false,
        },
      });
    }
  },
};

export const eqnarray: Rule = {
  code: "eqnarray",
  category: "deprecated",
  level: "warning",
  fix: "none",
  description:
    "Finds the eqnarray environment, which spaces equations badly and can overprint equation numbers; align from amsmath replaces it (l2tabu).",
  check(document, report) {
    for (const environment of document.environments) {
      if (environment.name !== "eqnarray" && environment.name !== "eqnarray*")
        continue;
      report({
        from: environment.from,
        to: environment.to,
        message: `${environment.name} spaces equations badly; use ${environment.name.replace("eqnarray", "align")} from amsmath`,
      });
    }
  },
};

// Packages l2tabu and their own authors call obsolete, with replacements.
const OBSOLETE_PACKAGES: Record<string, string> = {
  a4: "geometry",
  a4wide: "geometry",
  anysize: "geometry",
  caption2: "caption",
  doublespace: "setspace",
  epsf: "graphicx",
  epsfig: "graphicx",
  fancyheadings: "fancyhdr",
  glossary: "glossaries",
  isolatin: "inputenc",
  isolatin1: "inputenc",
  mathptm: "newtxtext and newtxmath",
  palatino: "newpxtext and newpxmath",
  psfig: "graphicx",
  scrpage2: "scrlayer-scrpage",
  subfigure: "subcaption",
  t1enc: "fontenc with the T1 option",
  times: "newtxtext and newtxmath",
  umlaut: "inputenc",
};

export const obsoletePackage: Rule = {
  code: "obsolete-package",
  category: "deprecated",
  level: "warning",
  fix: "none",
  description:
    "Finds packages that have been replaced, such as epsfig, subfigure, a4wide and times (l2tabu).",
  check(document, report) {
    for (const command of document.commands) {
      if (
        command.name !== "\\usepackage" &&
        command.name !== "\\RequirePackage"
      )
        continue;
      const names = command.args.find((arg) => arg.name === "BracedGroup");
      if (!names) continue;
      const list = document.text.slice(names.from + 1, names.to - 1);
      for (const match of list.matchAll(/[^,\s%]+/g)) {
        const replacement = OBSOLETE_PACKAGES[match[0]];
        if (!replacement) continue;
        const from = names.from + 1 + match.index;
        report({
          from,
          to: from + match[0].length,
          message: `The ${match[0]} package is obsolete; use ${replacement}`,
        });
      }
    }
  },
};
