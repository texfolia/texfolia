import type { Tag, tags } from "@lezer/highlight";
import type { latexTags } from "@texfolia/codemirror-lang-latex";

import { extreme, hex, mix, readable, type Hex } from "./color";

export type Mode = "light" | "dark";

type LezerTag = {
  [K in keyof typeof tags]: (typeof tags)[K] extends Tag ? K : never;
}[keyof typeof tags];

/** A lezer tag by name, so this module stays free of CodeMirror code. */
export type TagName = LezerTag | `latex.${keyof typeof latexTags}`;

export type RoleGroup = "Interface" | "Code";

type RoleSpec = {
  group: RoleGroup;
  label: string;
  sample?: string;
  vars?: readonly `--${string}`[];
  tags?: readonly TagName[];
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
const text = { minimum: 4.5 };
const graphic = { minimum: 3 };

/**
 * Shadcn semantic tokens (shared with CodeMirror chrome) plus standard
 * CodeMirror syntax tokens, in resolution order.
 */
export const roleKeys = [
  "background",
  "foreground",
  "primary",
  "primaryForeground",
  "muted",
  "mutedForeground",
  "accent",
  "accentForeground",
  "border",
  "input",
  "ring",
  "destructive",
  "keyword",
  "type",
  "variable",
  "string",
  "property",
  "number",
  "comment",
  "operator",
  "punctuation",
] as const;

export type RoleKey = (typeof roleKeys)[number];
export type Palette = Record<RoleKey, Hex>;

export const roles: Readonly<Record<RoleKey, RoleSpec>> = {
  background: {
    group: "Interface",
    label: "Background",
    vars: ["--background"],
    derive: (_, mode) => hex(mode === "dark" ? "#0a0a0a" : "#ffffff"),
  },
  foreground: {
    group: "Interface",
    label: "Foreground",
    vars: ["--foreground", "--popover-foreground"],
    derive: (_, mode) => hex(mode === "dark" ? "#fafafa" : "#0a0a0a"),
    contrast: text,
  },
  primary: {
    group: "Interface",
    label: "Primary",
    vars: ["--primary"],
    derive: (palette) => palette.foreground,
    contrast: graphic,
  },
  primaryForeground: {
    group: "Interface",
    label: "Primary foreground",
    vars: ["--primary-foreground"],
    derive: (palette) =>
      readable(
        palette.background,
        palette.primary,
        4.5,
        extreme(palette.primary),
      ),
    contrast: { minimum: 4.5, against: "primary" },
  },
  muted: {
    group: "Interface",
    label: "Muted",
    vars: ["--muted", "--popover"],
    derive: (palette, mode) => shade(palette, mode === "dark" ? 0.06 : 0.025),
  },
  mutedForeground: {
    group: "Interface",
    label: "Muted foreground",
    vars: ["--muted-foreground"],
    derive: (palette) => shadeReadable(palette, 0.6, 4.5),
    contrast: text,
  },
  accent: {
    group: "Interface",
    label: "Accent",
    vars: ["--accent"],
    derive: (palette, mode) => shade(palette, mode === "dark" ? 0.12 : 0.06),
  },
  accentForeground: {
    group: "Interface",
    label: "Accent foreground",
    vars: ["--accent-foreground"],
    derive: (palette) => palette.foreground,
    contrast: { minimum: 4.5, against: "accent" },
  },
  border: {
    group: "Interface",
    label: "Border",
    vars: ["--border"],
    derive: (palette, mode) => shade(palette, mode === "dark" ? 0.15 : 0.11),
  },
  input: {
    group: "Interface",
    label: "Input",
    vars: ["--input"],
    derive: (palette) => shadeReadable(palette, 0.3, 3),
    contrast: graphic,
  },
  ring: {
    group: "Interface",
    label: "Ring",
    vars: ["--ring"],
    derive: (palette) =>
      readable(palette.primary, palette.background, 3, palette.foreground),
    contrast: graphic,
  },
  destructive: {
    group: "Interface",
    label: "Destructive",
    vars: ["--destructive"],
    derive: (palette, mode) =>
      readable(
        hex(mode === "dark" ? "#f48771" : "#b42318"),
        palette.background,
        4.5,
        extreme(palette.background),
      ),
    contrast: text,
  },
  keyword: {
    group: "Code",
    label: "Keyword",
    sample: "\\section",
    tags: ["latex.command", "keyword", "escape"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  type: {
    group: "Code",
    label: "Type",
    sample: "{theorem}",
    tags: ["latex.environment", "className", "typeName"],
    derive: (palette) => palette.keyword,
    contrast: text,
  },
  variable: {
    group: "Code",
    label: "Variable",
    sample: "$x^2$",
    tags: ["latex.math", "variableName"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  string: {
    group: "Code",
    label: "String",
    sample: "{Introduction}",
    tags: ["latex.argument", "latex.verbatim", "string", "monospace"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  property: {
    group: "Code",
    label: "Property",
    sample: "[width]",
    tags: [
      "latex.option",
      "latex.key",
      "latex.bibField",
      "attributeName",
      "propertyName",
      "labelName",
    ],
    derive: (palette) => palette.variable,
    contrast: text,
  },
  number: {
    group: "Code",
    label: "Number",
    sample: "0.8",
    tags: ["number", "bool", "atom"],
    derive: (palette) => palette.variable,
    contrast: text,
  },
  comment: {
    group: "Code",
    label: "Comment",
    sample: "% note",
    tags: ["comment"],
    derive: (palette) => palette.mutedForeground,
    contrast: graphic,
  },
  operator: {
    group: "Code",
    label: "Operator",
    sample: "+ =",
    tags: ["operator"],
    derive: (palette) => palette.foreground,
    contrast: text,
  },
  punctuation: {
    group: "Code",
    label: "Punctuation",
    sample: "{ }",
    tags: ["brace", "squareBracket", "paren", "punctuation", "separator"],
    derive: (palette) => palette.foreground,
    contrast: graphic,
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
