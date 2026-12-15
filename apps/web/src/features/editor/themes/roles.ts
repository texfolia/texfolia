import type { Tag, tags } from "@lezer/highlight";
import type { latexTags } from "@texfolia/codemirror-lang-latex";

import { extreme, hex, mix, readable, withAlpha, type Hex } from "./color";

export type Mode = "light" | "dark";

type LezerTag = {
  [K in keyof typeof tags]: (typeof tags)[K] extends Tag ? K : never;
}[keyof typeof tags];

/** A lezer tag by name, so this module stays free of CodeMirror code. */
export type TagName = LezerTag | `latex.${keyof typeof latexTags}`;

export type RoleGroup =
  | "Foundation"
  | "Interface"
  | "Status"
  | "Editor"
  | "Syntax";

type RoleSpec = {
  group: RoleGroup;
  label: string;
  sample?: string;
  vars?: readonly `--${string}`[];
  tags?: readonly TagName[];
  style?: { fontWeight?: "bold"; textDecoration?: "underline" };
  /** Reads only roles listed above it, which resolution has filled. */
  derive: (palette: Palette, mode: Mode) => Hex;
  contrast?: { minimum: number; against?: RoleKey };
};

type Basics = Record<"foreground" | "background", Hex>;
const shade = (palette: Basics, amount: number) =>
  mix(palette.foreground, palette.background, amount);
const shadeReadable = (palette: Basics, amount: number, minimum: number) =>
  readable(
    shade(palette, amount),
    palette.background,
    minimum,
    palette.foreground,
  );
const status = (light: string, dark: string) => (palette: Basics, mode: Mode) =>
  readable(
    hex(mode === "dark" ? dark : light),
    palette.background,
    4.5,
    extreme(palette.background),
  );
const text = { minimum: 4.5 };
const graphic = { minimum: 3 };

/**
 * Every color a theme sets, in resolution order. Presets name some of them,
 * and each role's `derive` fills the rest from the roles before it.
 */
export const roleKeys = [
  "background",
  "foreground",
  "accent",
  "accentForeground",
  "surface",
  "hover",
  "border",
  "control",
  "muted",
  "ring",
  "pdfBackdrop",
  "danger",
  "warning",
  "success",
  "info",
  "highlight",
  "caret",
  "selection",
  "selectionMatch",
  "activeLine",
  "gutterBackground",
  "gutterForeground",
  "gutterActiveForeground",
  "command",
  "environment",
  "math",
  "argument",
  "option",
  "key",
  "verbatim",
  "comment",
  "number",
  "bracket",
  "escape",
  "operator",
  "heading",
  "link",
] as const;

export type RoleKey = (typeof roleKeys)[number];
export type Palette = Record<RoleKey, Hex>;

export const roles: Readonly<Record<RoleKey, RoleSpec>> = {
  background: {
    group: "Foundation",
    label: "Background",
    vars: ["--background"],
    derive: (_, mode) => hex(mode === "dark" ? "#0a0a0a" : "#ffffff"),
  },
  foreground: {
    group: "Foundation",
    label: "Text",
    vars: ["--foreground", "--popover-foreground", "--accent-foreground"],
    derive: (_, mode) => hex(mode === "dark" ? "#fafafa" : "#0a0a0a"),
    contrast: text,
  },
  accent: {
    group: "Foundation",
    label: "Accent",
    vars: ["--primary"],
    derive: (palette) => palette.foreground,
    contrast: graphic,
  },
  accentForeground: {
    group: "Foundation",
    label: "Text on accent",
    vars: ["--primary-foreground"],
    derive: (palette) =>
      readable(
        palette.background,
        palette.accent,
        4.5,
        extreme(palette.accent),
      ),
    contrast: { minimum: 4.5, against: "accent" },
  },
  surface: {
    group: "Interface",
    label: "Panels",
    vars: ["--muted", "--popover"],
    derive: (palette, mode) => shade(palette, mode === "dark" ? 0.06 : 0.025),
  },
  hover: {
    group: "Interface",
    label: "Hover",
    vars: ["--accent"],
    derive: (palette, mode) => shade(palette, mode === "dark" ? 0.12 : 0.06),
  },
  border: {
    group: "Interface",
    label: "Borders",
    vars: ["--border"],
    derive: (palette, mode) => shade(palette, mode === "dark" ? 0.15 : 0.11),
  },
  control: {
    group: "Interface",
    label: "Control edges",
    vars: ["--input"],
    derive: (palette) => shadeReadable(palette, 0.3, 3),
    contrast: graphic,
  },
  muted: {
    group: "Interface",
    label: "Secondary text",
    vars: ["--muted-foreground"],
    derive: (palette) => shadeReadable(palette, 0.6, 4.5),
    contrast: text,
  },
  ring: {
    group: "Interface",
    label: "Focus ring",
    vars: ["--ring"],
    derive: (palette) =>
      readable(palette.accent, palette.background, 3, palette.foreground),
    contrast: graphic,
  },
  pdfBackdrop: {
    group: "Interface",
    label: "PDF backdrop",
    vars: ["--pdf-surround"],
    derive: (palette) => shade(palette, 0.09),
  },
  danger: {
    group: "Status",
    label: "Errors",
    vars: ["--destructive"],
    derive: status("#b42318", "#f48771"),
    contrast: text,
  },
  warning: {
    group: "Status",
    label: "Warnings",
    vars: ["--warning"],
    derive: status("#875900", "#d29922"),
    contrast: text,
  },
  success: {
    group: "Status",
    label: "Success",
    vars: ["--success"],
    derive: status("#1a7f37", "#3fb950"),
    contrast: text,
  },
  info: {
    group: "Status",
    label: "Information",
    vars: ["--info"],
    derive: status("#0961cc", "#58a6ff"),
    contrast: text,
  },
  highlight: {
    group: "Status",
    label: "Commented text",
    vars: ["--highlight"],
    derive: () => hex("#f59e0b"),
  },
  caret: {
    group: "Editor",
    label: "Cursor",
    derive: (palette) => palette.accent,
    contrast: graphic,
  },
  selection: {
    group: "Editor",
    label: "Selection",
    derive: (palette, mode) =>
      mix(palette.accent, palette.background, mode === "dark" ? 0.3 : 0.18),
  },
  selectionMatch: {
    group: "Editor",
    label: "Selection matches",
    derive: (palette) => withAlpha(palette.selection, 0.5),
  },
  activeLine: {
    group: "Editor",
    label: "Current line",
    derive: (palette, mode) => shade(palette, mode === "dark" ? 0.05 : 0.03),
  },
  gutterBackground: {
    group: "Editor",
    label: "Gutter",
    derive: (palette) => palette.background,
  },
  gutterForeground: {
    group: "Editor",
    label: "Line numbers",
    derive: (palette) => shadeReadable(palette, 0.4, 3),
    contrast: graphic,
  },
  gutterActiveForeground: {
    group: "Editor",
    label: "Current line number",
    derive: (palette) => palette.foreground,
    contrast: graphic,
  },
  command: {
    group: "Syntax",
    label: "Commands",
    sample: "\\section",
    tags: ["latex.command", "keyword"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  environment: {
    group: "Syntax",
    label: "Environments",
    sample: "{theorem}",
    tags: ["latex.environment", "className", "typeName"],
    derive: (palette) => palette.command,
    contrast: text,
  },
  math: {
    group: "Syntax",
    label: "Math",
    sample: "$x^2$",
    tags: ["latex.math", "variableName"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  argument: {
    group: "Syntax",
    label: "Arguments",
    sample: "{Introduction}",
    tags: ["latex.argument", "string"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  option: {
    group: "Syntax",
    label: "Options",
    sample: "[width]",
    tags: ["latex.option", "attributeName"],
    derive: (palette) => palette.math,
    contrast: text,
  },
  key: {
    group: "Syntax",
    label: "BibTeX fields",
    sample: "author =",
    tags: ["latex.key", "latex.bibField", "propertyName", "labelName"],
    derive: (palette) => palette.option,
    contrast: text,
  },
  verbatim: {
    group: "Syntax",
    label: "Verbatim",
    sample: "\\verb|x|",
    tags: ["latex.verbatim", "monospace"],
    derive: (palette) => palette.argument,
    contrast: text,
  },
  comment: {
    group: "Syntax",
    label: "Comments",
    sample: "% note",
    tags: ["comment"],
    derive: (palette) => palette.muted,
    contrast: graphic,
  },
  number: {
    group: "Syntax",
    label: "Numbers",
    sample: "0.8",
    tags: ["number", "bool", "atom"],
    derive: (palette) => palette.math,
    contrast: text,
  },
  bracket: {
    group: "Syntax",
    label: "Brackets",
    sample: "{ }",
    tags: ["brace", "squareBracket", "paren", "punctuation", "separator"],
    derive: (palette) => palette.foreground,
    contrast: graphic,
  },
  escape: {
    group: "Syntax",
    label: "Escapes",
    sample: "\\%",
    tags: ["escape"],
    derive: (palette) => palette.command,
    contrast: text,
  },
  operator: {
    group: "Syntax",
    label: "Operators",
    sample: "+ =",
    tags: ["operator"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  heading: {
    group: "Syntax",
    label: "Headings",
    sample: "# Title",
    tags: ["heading"],
    style: { fontWeight: "bold" },
    derive: (palette) => palette.command,
    contrast: text,
  },
  link: {
    group: "Syntax",
    label: "Links",
    sample: "https://",
    tags: ["link", "url"],
    style: { textDecoration: "underline" },
    derive: (palette) => palette.accent,
    contrast: text,
  },
};

export type Role = RoleSpec & { key: RoleKey };

export const roleList: readonly Role[] = roleKeys.map((key) => ({
  ...roles[key],
  key,
}));

export function isRoleKey(value: unknown): value is RoleKey {
  return typeof value === "string" && Object.hasOwn(roles, value);
}

export const roleGroups: readonly {
  group: RoleGroup;
  roles: readonly Role[];
}[] = [...new Set(roleList.map((role) => role.group))].map((group) => ({
  group,
  roles: roleList.filter((role) => role.group === group),
}));
