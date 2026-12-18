import type { SpellingConfig } from "@texfolia/latex";
import { rules } from "@texfolia/lint";

import type { SpellingSettings } from "~/lib/editor/spelling/languages";

import type { Settings } from "./settings.schema";

export type SettingScope = "user" | "project";

export type SettingSection = { id: string; title: string };

export type SettingEntry = {
  /** The same id in both scopes means the project's value wins. */
  id: string;
  scope: SettingScope;
  section: string;
  title: string;
  description: string;
  keywords?: readonly string[];
};

export const settingSections: Record<SettingScope, readonly SettingSection[]> =
  {
    user: [
      { id: "appearance", title: "Appearance" },
      { id: "editor", title: "Editor" },
      { id: "compile", title: "Compile" },
      { id: "spelling", title: "Spelling and grammar" },
    ],
    project: [
      { id: "compile", title: "Compile" },
      { id: "spelling", title: "Spelling and grammar" },
      { id: "formatting", title: "Formatting" },
      { id: "linting", title: "Linting" },
    ],
  };

const spellingLanguage = {
  id: "spelling.language",
  section: "spelling",
  title: "Language",
  keywords: ["dictionary", "harper", "english"],
} as const;
const spellingGrammar = {
  id: "spelling.grammar",
  section: "spelling",
  title: "Check grammar",
  keywords: ["harper"],
} as const;

export const settingEntries: readonly SettingEntry[] = [
  {
    id: "appearance.scheme",
    scope: "user",
    section: "appearance",
    title: "Color scheme",
    description: "Follow your system, or always use the light or dark theme.",
    keywords: ["color", "dark", "light", "mode", "system"],
  },
  {
    id: "appearance.light",
    scope: "user",
    section: "appearance",
    title: "Light theme",
    description: "Colors used when the color scheme is light.",
    keywords: ["color", "theme", "custom", "palette"],
  },
  {
    id: "appearance.dark",
    scope: "user",
    section: "appearance",
    title: "Dark theme",
    description: "Colors used when the color scheme is dark.",
    keywords: ["color", "theme", "custom", "palette"],
  },
  {
    id: "editor.fontSize",
    scope: "user",
    section: "editor",
    title: "Font size",
    description: "The source editor's text size, in pixels.",
    keywords: ["text", "zoom"],
  },
  {
    id: "editor.keymap",
    scope: "user",
    section: "editor",
    title: "Keymap",
    description: "Key bindings for the source editor, such as Vim or Emacs.",
    keywords: ["vim", "emacs", "keyboard", "shortcuts"],
  },
  {
    id: "editor.wrapLines",
    scope: "user",
    section: "editor",
    title: "Wrap long lines",
    description: "Wrap lines at the edge of the editor instead of scrolling.",
    keywords: ["soft wrap"],
  },
  {
    id: "editor.equationPreview",
    scope: "user",
    section: "editor",
    title: "Inline equation preview",
    description: "Show rendered math next to the equation under the cursor.",
    keywords: ["math", "mathjax", "katex"],
  },
  {
    id: "editor.lintDelay",
    scope: "user",
    section: "editor",
    title: "Lint delay",
    description: "How long to wait after typing before updating problems.",
    keywords: ["diagnostics", "problems"],
  },
  {
    id: "compile.onSave",
    scope: "user",
    section: "compile",
    title: "Compile on save",
    description: "Compile the main document each time you save.",
    keywords: ["build", "pdf"],
  },
  {
    id: "compile.fastPreview",
    scope: "user",
    section: "compile",
    title: "Fast PDF preview",
    description:
      "Show a quick single-pass PDF first, and finish references in the background.",
    keywords: ["build", "pdf"],
  },
  {
    id: "compile.afterIdle",
    scope: "user",
    section: "compile",
    title: "Compile after inactivity",
    description: "Save and compile after you stop typing for a while.",
    keywords: ["auto", "build", "idle"],
  },
  {
    ...spellingLanguage,
    scope: "user",
    description:
      "The language prose is checked in, for projects that don't set one.",
  },
  {
    ...spellingGrammar,
    scope: "user",
    description:
      "Check grammar as well as spelling, for projects that don't set it.",
  },
  {
    id: "compile.main",
    scope: "project",
    section: "compile",
    title: "Main document",
    description: "The file Texfolia compiles, relative to texfolia.toml.",
    keywords: ["root", "entry", "tex"],
  },
  {
    id: "compile.engine",
    scope: "project",
    section: "compile",
    title: "Engine",
    description:
      "The TeX Live engine that builds the PDF. The first build after a change starts from scratch.",
    keywords: ["pdflatex", "xelatex", "lualatex", "tex live"],
  },
  {
    ...spellingLanguage,
    scope: "project",
    description:
      "The language prose is checked in, for everyone in this project. Overrides your own setting.",
  },
  {
    ...spellingGrammar,
    scope: "project",
    description:
      "Check grammar as well as spelling, for everyone in this project. Overrides your own setting.",
  },
  {
    id: "fmt.wrap",
    scope: "project",
    section: "formatting",
    title: "Wrap long lines",
    description: "Break lines longer than the line length when formatting.",
    keywords: ["tex-fmt", "format"],
  },
  {
    id: "fmt.wraplen",
    scope: "project",
    section: "formatting",
    title: "Line length",
    description: "The length lines wrap at when formatting.",
    keywords: ["tex-fmt", "format", "width", "columns"],
  },
  {
    id: "fmt.tabsize",
    scope: "project",
    section: "formatting",
    title: "Indent size",
    description: "Indentation characters per level.",
    keywords: ["tex-fmt", "format", "tab"],
  },
  {
    id: "fmt.tabchar",
    scope: "project",
    section: "formatting",
    title: "Indent with",
    description: "Indent with spaces or tabs.",
    keywords: ["tex-fmt", "format", "tab", "space"],
  },
  {
    id: "fmt.format-tables",
    scope: "project",
    section: "formatting",
    title: "Align tables",
    description: "Line up the columns of tables when formatting.",
    keywords: ["tex-fmt", "format", "tabular"],
  },
  ...rules.map((rule): SettingEntry => ({
    id: `lint.rules.${rule.code}`,
    scope: "project",
    section: "linting",
    title: rule.code,
    description: rule.description,
    keywords: [rule.category, "lint", "rule"],
  })),
];

function haystack(entry: SettingEntry) {
  const section = settingSections[entry.scope].find(
    ({ id }) => id === entry.section,
  );
  return [
    entry.title,
    entry.description,
    entry.id,
    section?.title ?? "",
    ...(entry.keywords ?? []),
  ]
    .join(" ")
    .toLowerCase();
}

/** Every word of the query appears in the setting's text, in any order. */
export function matchesSetting(entry: SettingEntry, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = haystack(entry);
  return words.every((word) => text.includes(word));
}

/** The scope's sections that have settings matching the query, in order. */
export function searchSettings(scope: SettingScope, query: string) {
  return settingSections[scope].flatMap((section) => {
    const entries = settingEntries.filter(
      (entry) =>
        entry.scope === scope &&
        entry.section === section.id &&
        matchesSetting(entry, query),
    );
    return entries.length ? [{ section, entries }] : [];
  });
}

/** Spelling in effect: the project's texfolia.toml over the user's defaults. */
export function resolveSpelling(
  project: SpellingConfig | undefined,
  user: Settings["spelling"],
): SpellingSettings {
  return {
    language: project?.language ?? user.language,
    grammar: project?.grammar ?? user.grammar,
  };
}
