import {
  HighlightStyle,
  syntaxHighlighting,
  type TagStyle,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

import type { ClassicThemeId } from "./theme-catalog";
import {
  catalogTheme,
  isThemeId,
  type resolveTheme,
  type ThemeDefinition,
  type ThemeId,
} from "./themes";

function createThemeExtension(
  definition: ThemeDefinition,
  styles: readonly TagStyle[],
): Extension {
  const { settings, mode } = definition;
  const gutters: Record<string, string> = {};
  if (settings.gutterBackground)
    gutters.backgroundColor = settings.gutterBackground;
  if (settings.gutterForeground) gutters.color = settings.gutterForeground;
  if (settings.gutterBorder) gutters.borderRightColor = settings.gutterBorder;

  const activeLineGutter: Record<string, string> = {};
  if (settings.gutterActiveForeground)
    activeLineGutter.color = settings.gutterActiveForeground;
  if (settings.lineHighlight)
    activeLineGutter.backgroundColor = settings.lineHighlight;

  const rules: Record<string, Record<string, string>> = {
    "&": {
      backgroundColor: settings.background,
      color: settings.foreground,
    },
    ".cm-gutters": gutters,
    ".cm-activeLineGutter": activeLineGutter,
  };
  if (settings.caret) {
    rules[".cm-content"] = { caretColor: settings.caret };
    rules[".cm-cursor, .cm-dropCursor"] = { borderLeftColor: settings.caret };
  }
  if (settings.lineHighlight)
    rules[".cm-activeLine"] = { backgroundColor: settings.lineHighlight };
  if (settings.selection)
    rules[
      "&.cm-focused .cm-selectionBackground, & .cm-line::selection, & .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection"
    ] = { background: `${settings.selection} !important` };
  if (settings.selectionMatch)
    rules["& .cm-selectionMatch"] = {
      backgroundColor: settings.selectionMatch,
    };

  return [
    EditorView.theme(rules, { dark: mode === "dark" }),
    syntaxHighlighting(HighlightStyle.define(styles)),
  ];
}

function githubStyles(p: {
  tag: string;
  comment: string;
  classProp: string;
  varOp: string;
  keyword: string;
  string: string;
  name: string;
  heading: string;
  deleted: string;
  atom: string;
  url?: string;
  invalid: string;
}): readonly TagStyle[] {
  return [
    { tag: [t.standard(t.tagName), t.tagName], color: p.tag },
    { tag: [t.comment, t.bracket], color: p.comment },
    { tag: [t.className, t.propertyName], color: p.classProp },
    {
      tag: [t.variableName, t.attributeName, t.number, t.operator],
      color: p.varOp,
    },
    { tag: [t.keyword, t.typeName, t.typeOperator], color: p.keyword },
    { tag: [t.string, t.meta, t.regexp], color: p.string },
    { tag: [t.name, t.quote], color: p.name },
    { tag: [t.heading, t.strong], color: p.heading, fontWeight: "bold" },
    { tag: [t.emphasis], color: p.heading, fontStyle: "italic" },
    { tag: [t.deleted], color: p.deleted, backgroundColor: "#ffeef0" },
    { tag: [t.atom, t.bool, t.special(t.variableName)], color: p.atom },
    ...(p.url
      ? [{ tag: [t.url, t.escape, t.regexp, t.link], color: p.url }]
      : []),
    { tag: t.link, textDecoration: "underline" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    { tag: t.invalid, color: p.invalid },
  ];
}

function gruvboxStyles(p: {
  red: string;
  aqua: string;
  blue: string;
  green: string;
  fg: string;
  purple: string;
  yellow: string;
  orange: string;
  gray: string;
  link: string;
}): readonly TagStyle[] {
  return [
    { tag: [t.keyword, t.operator, t.operatorKeyword], color: p.red },
    {
      tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName],
      color: p.aqua,
    },
    {
      tag: [
        t.variableName,
        t.angleBracket,
        t.processingInstruction,
        t.inserted,
      ],
      color: p.blue,
    },
    { tag: [t.function(t.variableName)], color: p.green, fontWeight: "bold" },
    {
      tag: [t.labelName, t.definition(t.name), t.separator, t.brace, t.string],
      color: p.fg,
    },
    {
      tag: [
        t.color,
        t.constant(t.name),
        t.standard(t.name),
        t.number,
        t.changed,
        t.modifier,
        t.self,
        t.namespace,
        t.url,
        t.escape,
        t.special(t.string),
        t.atom,
        t.bool,
        t.special(t.variableName),
      ],
      color: p.purple,
    },
    { tag: [t.annotation, t.contentSeparator], color: p.red },
    { tag: [t.typeName, t.className, t.meta], color: p.yellow },
    { tag: [t.tagName], color: p.aqua, fontWeight: "bold" },
    { tag: [t.squareBracket], color: p.orange },
    { tag: [t.attributeName, t.regexp], color: p.aqua },
    { tag: [t.quote], color: p.gray },
    { tag: t.link, color: p.link, textDecoration: "underline" },
    { tag: [t.comment], color: p.gray, fontStyle: "italic" },
    { tag: t.strong, fontWeight: "bold", color: p.orange },
    { tag: t.emphasis, fontStyle: "italic", color: p.green },
    { tag: t.strikethrough, textDecoration: "line-through" },
    {
      tag: [t.heading, t.heading1, t.heading2],
      fontWeight: "bold",
      color: p.green,
    },
    { tag: [t.heading3, t.heading4], fontWeight: "bold", color: p.yellow },
    { tag: [t.heading5, t.heading6], color: p.yellow },
    { tag: t.invalid, color: p.orange, borderBottom: `1px dotted ${p.red}` },
  ];
}

function solarizedStyles(
  comment: string,
  command: string,
): readonly TagStyle[] {
  return [
    { tag: [t.keyword, t.operator, t.operatorKeyword], color: command },
    {
      tag: [
        t.name,
        t.deleted,
        t.character,
        t.macroName,
        t.definition(t.name),
        t.separator,
        t.atom,
        t.bool,
        t.special(t.variableName),
      ],
      color: "#268BD2",
    },
    {
      tag: [t.propertyName, t.function(t.variableName), t.labelName],
      color: "#268BD2",
    },
    {
      tag: [t.processingInstruction, t.string, t.inserted, t.special(t.string)],
      color: "#2AA198",
    },
    {
      tag: [t.color, t.constant(t.name), t.standard(t.name)],
      color: "#CB4B16",
    },
    { tag: [t.className], color: "#268BD2" },
    {
      tag: [t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace],
      color: "#D33682",
    },
    { tag: [t.typeName], color: "#859900" },
    { tag: [t.url, t.escape, t.regexp, t.link], color: "#DC322F" },
    { tag: [t.meta, t.comment], color: comment },
    { tag: t.tagName, color: "#268BD2" },
    { tag: t.strong, fontWeight: "bold" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.link, textDecoration: "underline" },
    { tag: t.heading, fontWeight: "bold", color: "#268BD2" },
    { tag: t.invalid, color: "#DC322F" },
    { tag: t.strikethrough, textDecoration: "line-through" },
  ];
}

function vscodeStyles(p: {
  keyword: string;
  control: string;
  name: string;
  type: string;
  fn: string;
  number: string;
  operator: string;
  angle: string;
  regexp: string;
  string: string;
  comment: string;
  link: string;
  invalid: string;
}): readonly TagStyle[] {
  return [
    {
      tag: [
        t.keyword,
        t.operatorKeyword,
        t.modifier,
        t.color,
        t.constant(t.name),
        t.standard(t.name),
        t.standard(t.tagName),
        t.special(t.brace),
        t.atom,
        t.bool,
        t.special(t.variableName),
      ],
      color: p.keyword,
    },
    { tag: [t.controlKeyword, t.moduleKeyword], color: p.control },
    {
      tag: [
        t.name,
        t.deleted,
        t.character,
        t.macroName,
        t.propertyName,
        t.variableName,
        t.labelName,
        t.definition(t.name),
      ],
      color: p.name,
    },
    { tag: t.heading, fontWeight: "bold", color: p.name },
    {
      tag: [
        t.typeName,
        t.className,
        t.tagName,
        t.changed,
        t.annotation,
        t.self,
        t.namespace,
      ],
      color: p.type,
    },
    {
      tag: [t.function(t.variableName), t.function(t.propertyName)],
      color: p.fn,
    },
    { tag: [t.number], color: p.number },
    {
      tag: [t.operator, t.punctuation, t.separator, t.url, t.escape],
      color: p.operator,
    },
    { tag: [t.regexp], color: p.regexp },
    {
      tag: [t.special(t.string), t.processingInstruction, t.string, t.inserted],
      color: p.string,
    },
    { tag: [t.angleBracket], color: p.angle },
    { tag: t.strong, fontWeight: "bold" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    { tag: [t.meta, t.comment], color: p.comment },
    { tag: t.link, color: p.link, textDecoration: "underline" },
    { tag: t.invalid, color: p.invalid },
  ];
}

function commandColor(id: ClassicThemeId) {
  return catalogTheme(id).settings.syntax;
}
const themeStyles: Record<ClassicThemeId, readonly TagStyle[]> = {
  dracula: [
    { tag: t.comment, color: "#6272a4" },
    { tag: t.string, color: "#f1fa8c" },
    { tag: t.atom, color: "#bd93f9" },
    { tag: t.meta, color: "#f8f8f2" },
    { tag: [t.keyword, t.operator, t.tagName], color: commandColor("dracula") },
    { tag: [t.function(t.propertyName), t.propertyName], color: "#66d9ef" },
    {
      tag: [
        t.definition(t.variableName),
        t.function(t.variableName),
        t.className,
        t.attributeName,
      ],
      color: "#50fa7b",
    },
  ],
  githubDark: githubStyles({
    tag: "#7ee787",
    comment: "#8b949e",
    classProp: "#d2a8ff",
    varOp: "#79c0ff",
    keyword: commandColor("githubDark"),
    string: "#a5d6ff",
    name: "#7ee787",
    heading: "#d2a8ff",
    deleted: "#ffdcd7",
    atom: "#ffab70",
    invalid: "#f97583",
  }),
  githubLight: githubStyles({
    tag: "#116329",
    comment: "#6a737d",
    classProp: "#6f42c1",
    varOp: "#005cc5",
    keyword: commandColor("githubLight"),
    string: "#032f62",
    name: "#22863a",
    heading: "#24292e",
    deleted: "#b31d28",
    atom: "#e36209",
    url: "#032f62",
    invalid: "#cb2431",
  }),
  gruvboxDark: gruvboxStyles({
    red: commandColor("gruvboxDark"),
    aqua: "#8ec07c",
    blue: "#83a598",
    green: "#b8bb26",
    fg: "#ebdbb2",
    purple: "#d3869b",
    yellow: "#fabd2f",
    orange: "#fe8019",
    gray: "#928374",
    link: "#a89984",
  }),
  gruvboxLight: gruvboxStyles({
    red: commandColor("gruvboxLight"),
    aqua: "#427b58",
    blue: "#076678",
    green: "#79740e",
    fg: "#3c3836",
    purple: "#8f3f71",
    yellow: "#b57614",
    orange: "#af3a03",
    gray: "#928374",
    link: "#7c6f64",
  }),
  nord: [
    {
      tag: [
        t.keyword,
        t.color,
        t.constant(t.name),
        t.standard(t.name),
        t.regexp,
      ],
      color: commandColor("nord"),
    },
    {
      tag: [
        t.name,
        t.deleted,
        t.character,
        t.propertyName,
        t.macroName,
        t.meta,
      ],
      color: "#88c0d0",
    },
    {
      tag: [
        t.variableName,
        t.function(t.variableName),
        t.brace,
        t.url,
        t.escape,
        t.special(t.string),
        t.processingInstruction,
        t.inserted,
      ],
      color: "#8fbcbb",
    },
    { tag: [t.labelName], color: "#81a1c1" },
    {
      tag: [
        t.definition(t.name),
        t.separator,
        t.operator,
        t.operatorKeyword,
        t.string,
      ],
      color: "#a3be8c",
    },
    { tag: [t.annotation], color: "#d30102" },
    {
      tag: [
        t.number,
        t.changed,
        t.modifier,
        t.self,
        t.namespace,
        t.tagName,
        t.quote,
      ],
      color: "#b48ead",
    },
    {
      tag: [t.typeName, t.className, t.attributeName, t.contentSeparator],
      color: "#ebcb8b",
    },
    { tag: [t.squareBracket], color: "#bf616a" },
    {
      tag: [t.angleBracket, t.atom, t.bool, t.special(t.variableName)],
      color: "#d08770",
    },
    { tag: t.link, color: "#a3be8c", textDecoration: "underline" },
    { tag: [t.monospace], color: "#d8dee9", fontStyle: "italic" },
    { tag: [t.comment], color: "#4c566a", fontStyle: "italic" },
    { tag: t.strong, fontWeight: "bold", color: "#5e81ac" },
    { tag: t.emphasis, fontStyle: "italic", color: "#5e81ac" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    {
      tag: [t.heading, t.heading1, t.heading2, t.heading3, t.heading4],
      fontWeight: "bold",
      color: "#5e81ac",
    },
    { tag: [t.heading5, t.heading6], color: "#5e81ac" },
    { tag: t.invalid, color: "#434c5e", borderBottom: "1px dotted #d30102" },
  ],
  solarizedDark: solarizedStyles("#586E75", commandColor("solarizedDark")),
  solarizedLight: solarizedStyles("#93A1A1", commandColor("solarizedLight")),
  tokyoNight: [
    {
      tag: [
        t.keyword,
        t.color,
        t.constant(t.name),
        t.standard(t.name),
        t.operator,
        t.operatorKeyword,
      ],
      color: commandColor("tokyoNight"),
    },
    {
      tag: [
        t.name,
        t.deleted,
        t.character,
        t.macroName,
        t.definition(t.name),
        t.separator,
        t.className,
        t.atom,
        t.bool,
        t.special(t.variableName),
      ],
      color: "#c0caf5",
    },
    {
      tag: [t.propertyName, t.function(t.variableName), t.labelName],
      color: "#7aa2f7",
    },
    {
      tag: [t.processingInstruction, t.string, t.inserted, t.special(t.string)],
      color: "#9ece6a",
    },
    {
      tag: [t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace],
      color: "#ff9e64",
    },
    { tag: [t.typeName], color: "#0db9d7" },
    { tag: [t.url, t.escape, t.regexp, t.link], color: "#b4f9f8" },
    { tag: [t.meta, t.comment], color: "#444b6a" },
    { tag: t.strong, fontWeight: "bold" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.link, textDecoration: "underline" },
    { tag: t.heading, fontWeight: "bold", color: "#89ddff" },
    { tag: t.invalid, color: "#ff5370" },
    { tag: t.strikethrough, textDecoration: "line-through" },
  ],
  tokyoNightDay: [
    {
      tag: [t.keyword, t.typeName, t.operator, t.operatorKeyword],
      color: commandColor("tokyoNightDay"),
    },
    {
      tag: [
        t.name,
        t.deleted,
        t.character,
        t.macroName,
        t.propertyName,
        t.function(t.variableName),
        t.labelName,
        t.color,
        t.constant(t.name),
        t.standard(t.name),
        t.definition(t.name),
        t.separator,
        t.className,
        t.atom,
        t.bool,
        t.special(t.variableName),
      ],
      color: "#3760bf",
    },
    {
      tag: [
        t.processingInstruction,
        t.string,
        t.inserted,
        t.special(t.string),
        t.url,
        t.escape,
        t.regexp,
        t.link,
      ],
      color: "#587539",
    },
    {
      tag: [t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace],
      color: "#b15c00",
    },
    { tag: [t.meta, t.comment], color: "#848cb5" },
    { tag: t.strong, fontWeight: "bold" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.link, textDecoration: "underline" },
    { tag: t.heading, fontWeight: "bold", color: "#b15c00" },
    { tag: t.invalid, color: "#f52a65" },
    { tag: t.strikethrough, textDecoration: "line-through" },
  ],
  vscodeDark: vscodeStyles({
    keyword: commandColor("vscodeDark"),
    control: "#c586c0",
    name: "#9cdcfe",
    type: "#4ec9b0",
    fn: "#dcdcaa",
    number: "#b5cea8",
    operator: "#d4d4d4",
    angle: "#808080",
    regexp: "#d16969",
    string: "#ce9178",
    comment: "#6a9955",
    link: "#6a9955",
    invalid: "#ff0000",
  }),
  vscodeLight: vscodeStyles({
    keyword: commandColor("vscodeLight"),
    control: "#af00db",
    name: "#0070c1",
    type: "#267f99",
    fn: "#795e26",
    number: "#098658",
    operator: "#383a42",
    angle: "#383a42",
    regexp: "#af00db",
    string: "#a31515",
    comment: "#008000",
    link: "#4078f2",
    invalid: "#e45649",
  }),
};

const extensions = new Map<ThemeId, Extension>();

function paletteExtension(definition: ThemeDefinition) {
  const { foreground, background, caret, syntax } = definition.settings;
  const muted = `color-mix(in srgb, ${foreground} 78%, ${background})`;
  return createThemeExtension(
    {
      ...definition,
      settings: {
        ...definition.settings,
        gutterBackground: background,
        gutterForeground: muted,
        lineHighlight: `color-mix(in srgb, ${foreground} 5%, ${background})`,
        selection: `color-mix(in srgb, ${caret} 25%, ${background})`,
      },
    },
    [
      {
        tag: [t.keyword, t.typeName, t.tagName, t.heading, t.link],
        color: syntax,
      },
      {
        tag: t.string,
        color: definition.settings.string ?? caret,
      },
      { tag: t.number, color: definition.settings.number ?? caret },
      {
        tag: [t.atom, t.variableName, t.meta],
        color: caret,
      },
      { tag: [t.comment, t.bracket], color: muted },
      { tag: t.strong, fontWeight: "bold" },
      { tag: t.emphasis, fontStyle: "italic" },
      { tag: t.invalid, textDecoration: "underline wavy" },
    ],
  );
}

export function themeExtension(id: ThemeId): Extension {
  let extension = extensions.get(id);
  if (!extension) {
    const definition = catalogTheme(id);
    extension = Object.hasOwn(themeStyles, id)
      ? createThemeExtension(definition, themeStyles[id as ClassicThemeId])
      : paletteExtension(definition);
    extensions.set(id, extension);
  }
  return extension;
}

const editorThemes = new WeakMap<ReturnType<typeof resolveTheme>, Extension>();

/** The editor's look for an app theme. The same theme gives the same value. */
export function editorTheme(theme: ReturnType<typeof resolveTheme>): Extension {
  let extension = editorThemes.get(theme);
  if (!extension) {
    extension = createEditorTheme(theme);
    editorThemes.set(theme, extension);
  }
  return extension;
}

function createEditorTheme(theme: ReturnType<typeof resolveTheme>): Extension {
  return [
    isThemeId(theme.id) ? themeExtension(theme.id) : paletteExtension(theme),
    EditorView.theme({
      "&.cm-focused": { outline: "none" },
      ".cm-panels, .cm-tooltip": {
        backgroundColor: theme.variables["--popover"],
        color: theme.variables["--foreground"],
        borderColor: theme.variables["--border"],
      },
    }),
  ];
}
