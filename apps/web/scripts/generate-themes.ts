// Writes src/features/editor/themes/catalog.generated.ts from the CodeMirror
// theme packages. Run with `bun run themes:generate`; reruns are no-ops.
import { HighlightStyle, type TagStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tagHighlighter, tags, type Tag } from "@lezer/highlight";
import { latexTags } from "@texfolia/codemirror-lang-latex";
import { bundledThemes } from "shiki/themes";

import { contrast, hex, type Hex } from "../src/features/editor/themes/color";
import {
  roleList,
  type Mode,
  type RoleKey,
  type TagName,
} from "../src/features/editor/themes/roles";

type Colors = Partial<Record<RoleKey, Hex>> &
  Record<"background" | "foreground", Hex>;
type Variant = { id: string; label: string; mode: Mode; colors: Colors };
type Family = { id: string; name: string; variants: Variant[] };

const output = new URL(
  "../src/features/editor/themes/catalog.generated.ts",
  import.meta.url,
).pathname;

function color(value: unknown): Hex | undefined {
  if (typeof value !== "string") return undefined;
  const rgba = Bun.color(value.replace(/\s*!important$/, ""), "{rgba}");
  if (!rgba || rgba.a === 0) return undefined;
  const opaque = Bun.color(rgba, "hex")!;
  if (rgba.a >= 1) return hex(opaque);
  return hex(
    opaque +
      Math.round(rgba.a * 255)
        .toString(16)
        .padStart(2, "0"),
  );
}

function defined(colors: Partial<Record<RoleKey, Hex | undefined>>) {
  return Object.fromEntries(
    Object.entries(colors).filter(([, value]) => value !== undefined),
  ) as Partial<Record<RoleKey, Hex>>;
}

function lezerTag(name: TagName): Tag {
  return name.startsWith("latex.")
    ? latexTags[name.slice(6) as keyof typeof latexTags]
    : (tags[name as keyof typeof tags] as Tag);
}

/** What each syntax role's own tag looks like in a preset's highlight style. */
function syntaxColors(specs: readonly TagStyle[]) {
  const highlighter = tagHighlighter(
    specs.map((spec, index) => ({ tag: spec.tag, class: `s${index}` })),
  );
  const colors: Partial<Record<RoleKey, Hex>> = {};
  for (const role of roleList) {
    if (!role.tags) continue;
    const classes = highlighter.style([lezerTag(role.tags[0]!)]);
    const index = classes?.split(" ").at(-1)?.slice(1);
    const value = index && color(specs[Number(index)]?.color);
    if (value) colors[role.key] = value;
  }
  return colors;
}

function highlightSpecs(extension: unknown): readonly TagStyle[] {
  const seen = new Set<unknown>();
  const visit = (value: unknown): readonly TagStyle[] | undefined => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (value instanceof HighlightStyle) return value.specs;
    for (const child of Array.isArray(value) ? value : Object.values(value)) {
      const found = visit(child);
      if (found) return found;
    }
  };
  const specs = visit(extension);
  if (!specs) throw new Error("No HighlightStyle in a theme extension");
  return specs;
}

const readableOn = (background: Hex, ...candidates: (Hex | undefined)[]) =>
  candidates.find((value) => value && contrast(value, background) >= 3);

let lastTheme: { spec: Record<string, Record<string, string>>; dark: boolean };
const editorTheme = EditorView.theme;
EditorView.theme = (spec, options) => {
  lastTheme = { spec: spec as typeof lastTheme.spec, dark: !!options?.dark };
  return editorTheme(spec, options);
};

const uiw = await import("@uiw/codemirror-themes-all");
const { flavors } = await import("@catppuccin/palette");
const catppuccin = await import("@catppuccin/codemirror");
const oneDark = await import("@codemirror/theme-one-dark");

function uiwVariant(init: keyof typeof uiw, label?: string) {
  const extension = (uiw[init] as () => unknown)();
  const { spec, dark } = lastTheme;
  const selection = Object.entries(spec).find(([selector]) =>
    selector.includes(".cm-selectionBackground"),
  )?.[1];
  const syntax = syntaxColors(highlightSpecs(extension));
  const background = color(spec["&"]?.backgroundColor)!;
  const colors = defined({
    background,
    foreground: color(spec["&"]?.color),
    accent: readableOn(
      background,
      syntax.command,
      color(spec[".cm-content"]?.caretColor),
    ),
    caret: color(spec[".cm-content"]?.caretColor),
    selection: color(selection?.background),
    selectionMatch: color(spec["& .cm-selectionMatch"]?.backgroundColor),
    activeLine: color(spec[".cm-activeLine"]?.backgroundColor),
    gutterBackground: color(spec[".cm-gutters"]?.backgroundColor),
    gutterForeground: color(spec[".cm-gutters"]?.color),
    gutterActiveForeground: color(spec[".cm-activeLineGutter"]?.color),
    ...syntax,
  }) as Colors;
  const mode: Mode = dark ? "dark" : "light";
  return { label: label ?? (dark ? "Dark" : "Light"), mode, colors };
}

function catppuccinVariant(name: keyof typeof flavors): Omit<Variant, "id"> {
  const flavor = flavors[name];
  const palette = flavor.colors;
  const extensions = {
    latte: catppuccin.catppuccinLatte,
    frappe: catppuccin.catppuccinFrappe,
    macchiato: catppuccin.catppuccinMacchiato,
    mocha: catppuccin.catppuccinMocha,
  };
  const syntax = syntaxColors(highlightSpecs(extensions[name]));
  const background = hex(palette.base.hex);
  return {
    label: flavor.name,
    mode: flavor.dark ? "dark" : "light",
    colors: defined({
      background,
      foreground: hex(palette.text.hex),
      accent: readableOn(background, syntax.command),
      surface: hex(palette.mantle.hex),
      hover: hex(palette.surface0.hex),
      muted: hex(palette.subtext0.hex),
      caret: hex(palette.rosewater.hex),
      selection: hex(`${palette.overlay2.hex}40`),
      activeLine: hex(palette.surface0.hex),
      gutterForeground: hex(palette.subtext0.hex),
      ...syntax,
    }) as Colors,
  };
}

function oneDarkVariant() {
  const palette = oneDark.color;
  return {
    label: "Dark",
    mode: "dark" as Mode,
    colors: defined({
      background: hex(palette.background),
      foreground: hex(palette.ivory),
      accent: hex(palette.cursor),
      surface: hex(palette.darkBackground),
      hover: hex(palette.highlightBackground),
      muted: hex(palette.stone),
      caret: hex(palette.cursor),
      selection: hex(palette.selection),
      activeLine: hex(palette.highlightBackground),
      gutterForeground: hex(palette.stone),
      gutterActiveForeground: hex(palette.ivory),
      ...syntaxColors(highlightSpecs(oneDark.oneDarkHighlightStyle)),
    }) as Colors,
  };
}

/** A role's color in a Shiki theme, by the longest TextMate scope that matches. */
async function shikiSyntax(name: "github-light" | "github-dark") {
  const theme = (await bundledThemes[name]()).default;
  const rules = (theme.tokenColors ?? []).flatMap((rule) =>
    [rule.scope ?? []]
      .flat()
      .filter((scope) => !scope.includes(" "))
      .map((scope) => ({ scope, color: rule.settings.foreground })),
  );
  const scopeColor = (scope: string) =>
    rules
      .filter(
        (rule) =>
          rule.color &&
          (scope === rule.scope || scope.startsWith(`${rule.scope}.`)),
      )
      .sort((a, b) => b.scope.length - a.scope.length)[0]!.color!;
  const scopes: Partial<Record<RoleKey, string>> = {
    command: "keyword",
    environment: "entity.name.type",
    math: "constant",
    argument: "string",
    option: "constant",
    number: "constant.numeric",
    comment: "comment",
    key: "variable",
    escape: "constant.character.escape",
  };
  return Object.fromEntries(
    Object.entries(scopes).map(([role, scope]) => [
      role,
      hex(scopeColor(scope)),
    ]),
  ) as Partial<Record<RoleKey, Hex>>;
}

async function texfolia(): Promise<Family> {
  return {
    id: "texfolia",
    name: "Texfolia",
    variants: [
      {
        id: "texfolia/light",
        label: "Light",
        mode: "light",
        colors: {
          background: hex("#ffffff"),
          foreground: hex("#0a0a0a"),
          accent: hex("#171717"),
          accentForeground: hex("#fafafa"),
          surface: hex("#fafafa"),
          border: hex("#e5e5e5"),
          muted: hex("#737373"),
          ring: hex("#a1a1a1"),
          ...(await shikiSyntax("github-light")),
        },
      },
      {
        id: "texfolia/dark",
        label: "Dark",
        mode: "dark",
        colors: {
          background: hex("#0a0a0a"),
          foreground: hex("#fafafa"),
          accent: hex("#e5e5e5"),
          accentForeground: hex("#171717"),
          surface: hex("#171717"),
          border: hex("#262626"),
          muted: hex("#a1a1a1"),
          ring: hex("#737373"),
          ...(await shikiSyntax("github-dark")),
        },
      },
    ],
  };
}

function own(
  name: string,
  mode: Mode,
  { background, foreground, accent, syntax }: Record<string, string>,
): Preset {
  return {
    name,
    variants: [
      {
        label: mode === "dark" ? "Dark" : "Light",
        mode,
        colors: {
          background: hex(background!),
          foreground: hex(foreground!),
          accent: hex(accent!),
          caret: hex(accent!),
          command: hex(syntax!),
          environment: hex(syntax!),
          argument: hex(accent!),
          math: hex(accent!),
          number: hex(accent!),
        },
      },
    ],
  };
}

const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");

type Preset = { name: string; variants: Omit<Variant, "id">[] };

const presets: Preset[] = [
  { name: "Abcdef", variants: [uiwVariant("abcdefInit")] },
  { name: "Abyss", variants: [uiwVariant("abyssInit")] },
  { name: "Android Studio", variants: [uiwVariant("androidstudioInit")] },
  { name: "Andromeda", variants: [uiwVariant("andromedaInit")] },
  { name: "Atom One", variants: [uiwVariant("atomoneInit")] },
  { name: "Aura", variants: [uiwVariant("auraInit")] },
  {
    name: "Basic",
    variants: [uiwVariant("basicLightInit"), uiwVariant("basicDarkInit")],
  },
  { name: "BBEdit", variants: [uiwVariant("bbeditInit")] },
  { name: "Bespin", variants: [uiwVariant("bespinInit")] },
  {
    name: "Catppuccin",
    variants: [
      catppuccinVariant("latte"),
      catppuccinVariant("frappe"),
      catppuccinVariant("macchiato"),
      catppuccinVariant("mocha"),
    ],
  },
  {
    name: "Console",
    variants: [uiwVariant("consoleLightInit"), uiwVariant("consoleDarkInit")],
  },
  { name: "Copilot", variants: [uiwVariant("copilotInit")] },
  { name: "Darcula", variants: [uiwVariant("darculaInit")] },
  { name: "Dracula", variants: [uiwVariant("draculaInit")] },
  {
    name: "Duotone",
    variants: [uiwVariant("duotoneLightInit"), uiwVariant("duotoneDarkInit")],
  },
  { name: "Eclipse", variants: [uiwVariant("eclipseInit")] },
  {
    name: "GitHub",
    variants: [uiwVariant("githubLightInit"), uiwVariant("githubDarkInit")],
  },
  {
    name: "Gruvbox",
    variants: [uiwVariant("gruvboxLightInit"), uiwVariant("gruvboxDarkInit")],
  },
  { name: "Kimbie", variants: [uiwVariant("kimbieInit")] },
  {
    name: "Material",
    variants: [uiwVariant("materialLightInit"), uiwVariant("materialDarkInit")],
  },
  { name: "Monokai", variants: [uiwVariant("monokaiInit")] },
  { name: "Monokai Dimmed", variants: [uiwVariant("monokaiDimmedInit")] },
  { name: "Noctis Lilac", variants: [uiwVariant("noctisLilacInit")] },
  { name: "Nord", variants: [uiwVariant("nordInit")] },
  { name: "Okaidia", variants: [uiwVariant("okaidiaInit")] },
  { name: "One Dark", variants: [oneDarkVariant()] },
  { name: "Quiet Light", variants: [uiwVariant("quietlightInit")] },
  { name: "Red", variants: [uiwVariant("redInit")] },
  {
    name: "Solarized",
    variants: [
      uiwVariant("solarizedLightInit"),
      uiwVariant("solarizedDarkInit"),
    ],
  },
  { name: "Sublime", variants: [uiwVariant("sublimeInit")] },
  {
    name: "Tokyo Night",
    variants: [
      uiwVariant("tokyoNightDayInit", "Day"),
      uiwVariant("tokyoNightInit", "Night"),
      uiwVariant("tokyoNightStormInit", "Storm"),
    ],
  },
  {
    name: "Tomorrow Night Blue",
    variants: [uiwVariant("tomorrowNightBlueInit")],
  },
  {
    name: "VS Code",
    variants: [uiwVariant("vscodeLightInit"), uiwVariant("vscodeDarkInit")],
  },
  {
    name: "White",
    variants: [uiwVariant("whiteLightInit"), uiwVariant("whiteDarkInit")],
  },
  {
    name: "Xcode",
    variants: [uiwVariant("xcodeLightInit"), uiwVariant("xcodeDarkInit")],
  },
  own("Parchment", "light", {
    background: "#faf5e9",
    foreground: "#393128",
    accent: "#985225",
    syntax: "#695292",
  }),
  own("Glacier", "light", {
    background: "#f0f6fc",
    foreground: "#1f3246",
    accent: "#1b5eaa",
    syntax: "#79509b",
  }),
  own("Sage", "light", {
    background: "#f1f6ef",
    foreground: "#243c32",
    accent: "#24674a",
    syntax: "#914454",
  }),
  own("Midnight", "dark", {
    background: "#101523",
    foreground: "#dce4fa",
    accent: "#99b5ff",
    syntax: "#d5aaff",
  }),
  own("Evergreen", "dark", {
    background: "#10231f",
    foreground: "#d9ebe1",
    accent: "#68dab0",
    syntax: "#f4c48b",
  }),
  own("Plum", "dark", {
    background: "#231926",
    foreground: "#f2dfef",
    accent: "#f3a8cf",
    syntax: "#c4b3ff",
  }),
];

const families: Family[] = [
  await texfolia(),
  ...presets
    .map((family) => {
      const id = slug(family.name);
      return {
        id,
        name: family.name,
        variants: family.variants.map((variant) => ({
          ...variant,
          id: `${id}/${slug(variant.label)}`,
        })),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en")),
];

const source = `// Generated by scripts/generate-themes.ts. Do not edit; run \`bun run themes:generate\`.
import type { GeneratedFamily } from "./catalog";

export const generatedFamilies: readonly GeneratedFamily[] = ${JSON.stringify(
  families.map(({ id, name, variants }) => ({
    id,
    name,
    variants: variants.map(({ id, label, mode, colors }) => ({
      id,
      label,
      mode,
      colors,
    })),
  })),
)};
`;

const formatter = Bun.spawn(["bun", "fmt", `--stdin-filepath=${output}`], {
  stdin: new Blob([source]),
  stdout: "pipe",
});
const formatted = await new Response(formatter.stdout).text();
if ((await formatter.exited) !== 0) throw new Error("bun fmt failed");
await Bun.write(output, formatted);
console.log(
  `Wrote ${families.length} families, ${families.reduce((sum, family) => sum + family.variants.length, 0)} variants.`,
);
