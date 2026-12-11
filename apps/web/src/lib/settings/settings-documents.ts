// The user's settings.json and keybindings.json, like VS Code's. Each holds
// only what differs from the defaults, so the defaults can change without
// rewriting saved documents. `schemas/*.schema.json` are generated from these
// with `bun run schemas` and can be referenced as `$schema` once hosted.
import * as v from "valibot";

export const editorKeymaps = ["default", "vim", "emacs"] as const;
export type EditorKeymap = (typeof editorKeymaps)[number];

/** The workspace themes. The product app checks that its catalog matches. */
export const themeIds = [
  "dracula",
  "githubDark",
  "githubLight",
  "gruvboxDark",
  "gruvboxLight",
  "nord",
  "solarizedDark",
  "solarizedLight",
  "tokyoNight",
  "tokyoNightDay",
  "vscodeDark",
  "vscodeLight",
] as const;
export type ThemeId = (typeof themeIds)[number];

/** Seconds of editing inactivity before saving and compiling; 0 is off. */
export const autoCompileDelays = [0, 1, 2, 5] as const;
/** Milliseconds of editing inactivity before updating lint diagnostics; 0 is none. */
export const editorLintDelays = [0, 150, 300, 500, 750] as const;
export type EditorLintDelay = (typeof editorLintDelays)[number];
export const editorFontSizes = { min: 10, max: 24 } as const;
export const maxPersonalWords = 5000;
// No regex flags: JSON Schema patterns cannot carry them.
export const personalWordPattern = /^[^\s\\{}$%]{1,64}$/;

/** Every app action that a keybinding can trigger. */
export const shortcutActionIds = [
  "settings",
  "shortcuts",
  "save",
  "saveWithoutCompiling",
  "compile",
  "cleanBuild",
  "bold",
  "italic",
  "underline",
  "heading0",
  "heading1",
  "heading2",
  "heading3",
  "heading4",
  "heading5",
  "heading6",
  "format",
  "markdown",
  "nextTab",
  "previousTab",
  "sidebar",
  "panel",
  "quickOpen",
  "commandPalette",
  "search",
  "projectSearch",
  "pdfSearch",
  "newProject",
] as const;
export type ShortcutActionId = (typeof shortcutActionIds)[number];

const schemaReference = v.pipe(
  v.string(),
  v.description("The JSON Schema this document follows."),
);

export const settingsDocumentSchema = v.pipe(
  v.strictObject({
    $schema: v.optional(schemaReference),
    "appearance.theme": v.optional(
      v.pipe(
        v.picklist(["system", ...themeIds]),
        v.description(
          "The workspace theme. `system` follows the system's light or dark appearance.",
        ),
      ),
    ),
    "appearance.pdfMode": v.optional(
      v.pipe(
        v.picklist(["original", "match"]),
        v.description(
          "`match` recolors the PDF preview to the theme; `original` keeps its colors.",
        ),
      ),
    ),
    "editor.fontSize": v.optional(
      v.pipe(
        v.number(),
        v.integer(),
        v.minValue(editorFontSizes.min),
        v.maxValue(editorFontSizes.max),
        v.description("Editor font size in pixels."),
      ),
    ),
    "editor.wrapLines": v.optional(
      v.pipe(v.boolean(), v.description("Wrap long lines in the editor.")),
    ),
    "editor.keymap": v.optional(
      v.pipe(
        v.picklist(editorKeymaps),
        v.description("The editor's key bindings: default, Vim, or Emacs."),
      ),
    ),
    "editor.equationPreview": v.optional(
      v.pipe(
        v.boolean(),
        v.description("Show a rendered preview of the equation at the cursor."),
      ),
    ),
    "editor.lintDelay": v.optional(
      v.pipe(
        v.picklist(editorLintDelays),
        v.description(
          "Milliseconds to wait after typing before updating lint diagnostics; 0 lints on every keystroke.",
        ),
      ),
    ),
    "compile.onSave": v.optional(
      v.pipe(v.boolean(), v.description("Compile when a file is saved.")),
    ),
    "compile.fastPreview": v.optional(
      v.pipe(
        v.boolean(),
        v.description(
          "Stream a fast single-pass preview PDF and finalize cross-references and bibliographies in the background.",
        ),
      ),
    ),
    "compile.afterIdle": v.optional(
      v.pipe(
        v.picklist(autoCompileDelays),
        v.description(
          "Seconds of editing inactivity before saving and compiling; 0 is off.",
        ),
      ),
    ),
    "spelling.words": v.optional(
      v.pipe(
        v.array(v.pipe(v.string(), v.regex(personalWordPattern))),
        v.maxLength(maxPersonalWords),
        v.description(
          "The personal dictionary, shared by every project. Lowercase words also accept capitalized forms.",
        ),
      ),
    ),
  }),
  v.title("Texfolia settings"),
  v.description("User settings that differ from the defaults."),
);
export type SettingsDocument = v.InferOutput<typeof settingsDocumentSchema>;

// A chord such as `Mod+Shift+S`. The product app also checks each chord's key
// names with TanStack Hotkeys, which JSON Schema cannot express.
const chordSchema = v.pipe(
  v.string(),
  v.regex(/^\S+$/, "A chord has no spaces; use an array for a sequence."),
);
export const keybindingSchema = v.nullable(
  v.union([
    chordSchema,
    v.pipe(v.array(chordSchema), v.minLength(2), v.maxLength(4)),
  ]),
);

export const keybindingsDocumentSchema = v.pipe(
  v.strictObject({
    $schema: v.optional(schemaReference),
    ...Object.fromEntries(
      shortcutActionIds.map((id) => [
        id,
        v.optional(
          v.pipe(
            keybindingSchema,
            v.description(
              'A chord such as `Mod+Shift+S`, a sequence of up to four chords such as `["Mod+K", "S"]`, or null to unassign. `Mod` is Command on macOS and Control elsewhere.',
            ),
          ),
        ),
      ]),
    ),
  } as {
    $schema: v.OptionalSchema<typeof schemaReference, undefined>;
  } & Record<
    ShortcutActionId,
    v.OptionalSchema<typeof keybindingSchema, undefined>
  >),
  v.title("Texfolia keybindings"),
  v.description("Keyboard shortcuts that differ from the defaults."),
);
export type KeybindingsDocument = v.InferOutput<
  typeof keybindingsDocumentSchema
>;
