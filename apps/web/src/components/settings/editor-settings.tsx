import {
  editorKeymapLabels,
  editorKeymaps,
} from "@texfolia/codemirror-keymaps";
import { useId, useState } from "react";

import { Checkbox } from "#/components/ui/checkbox";
import { Field, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "#/components/ui/item";
import {
  NativeSelect,
  NativeSelectOption,
} from "#/components/ui/native-select";
import { draftOf } from "#/lib/settings/settings-store";
import {
  autoCompileDelays,
  editorLintDelays,
} from "#/lib/settings/settings.schema";
import { useSettings } from "#/providers/settings-provider";

export function EditorSettings() {
  const { editor, compile, setDraft } = useSettings((state) => ({
    editor: draftOf(state).editor,
    compile: draftOf(state).compile,
    setDraft: state.setDraft,
  }));
  const id = useId();
  return (
    <Item variant="outline">
      <ItemContent className="gap-5">
        <div>
          <ItemTitle>Editor</ItemTitle>
          <ItemDescription>
            Font, line wrapping, keymap, and saving are your preferences in this
            browser.
          </ItemDescription>
        </div>
        <FontSizeField />
        <Field orientation="horizontal">
          <Checkbox
            id={`${id}-wrap`}
            checked={editor.wrapLines}
            onCheckedChange={(wrapLines) =>
              setDraft("editor", { ...editor, wrapLines })
            }
          />
          <FieldLabel htmlFor={`${id}-wrap`}>
            Wrap lines in the editor
          </FieldLabel>
        </Field>
        <p className="text-muted-foreground text-xs">
          The editor toolbar’s Wrap lines control saves immediately.
        </p>
        <Field orientation="horizontal">
          <Checkbox
            id={`${id}-equation-preview`}
            checked={editor.equationPreview}
            onCheckedChange={(equationPreview) =>
              setDraft("editor", { ...editor, equationPreview })
            }
          />
          <FieldLabel htmlFor={`${id}-equation-preview`}>
            Preview equations in the editor
          </FieldLabel>
        </Field>
        <p className="text-muted-foreground text-xs">
          Shows a rendered preview when hovering over or editing a LaTeX math
          formula.
        </p>
        <Field>
          <FieldLabel htmlFor={`${id}-keymap`}>Keymap</FieldLabel>
          <NativeSelect
            id={`${id}-keymap`}
            value={editor.keymap}
            onChange={(event) => {
              const keymap = editorKeymaps.find(
                (keymap) => keymap === event.target.value,
              );
              if (keymap) setDraft("editor", { ...editor, keymap });
            }}
          >
            {editorKeymaps.map((keymap) => (
              <NativeSelectOption key={keymap} value={keymap}>
                {editorKeymapLabels[keymap]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <p className="text-muted-foreground text-xs">
          Vim and Emacs keep the Ctrl and Alt keys they use while the editor has
          focus. Save, Save &amp; compile, Clean build, and tab switching keep
          their shortcuts everywhere.
        </p>
        <Field>
          <FieldLabel htmlFor={`${id}-lint-delay`}>Lint delay</FieldLabel>
          <NativeSelect
            id={`${id}-lint-delay`}
            value={String(editor.lintDelay)}
            onChange={(event) => {
              const lintDelay = editorLintDelays.find(
                (ms) => String(ms) === event.target.value,
              );
              if (lintDelay !== undefined)
                setDraft("editor", { ...editor, lintDelay });
            }}
          >
            {editorLintDelays.map((ms) => (
              <NativeSelectOption key={ms} value={ms}>
                {ms ? `${ms} ms` : "None (every keystroke)"}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <p className="text-muted-foreground text-xs">
          How long to wait after typing before updating LaTeX lint diagnostics.
          None lints on every keystroke.
        </p>
        <Field orientation="horizontal">
          <Checkbox
            id={`${id}-compile`}
            checked={compile.onSave}
            onCheckedChange={(onSave) =>
              setDraft("compile", { ...compile, onSave })
            }
          />
          <FieldLabel htmlFor={`${id}-compile`}>
            Compile after saving
          </FieldLabel>
        </Field>
        <p className="text-muted-foreground text-xs">
          Save reuses the build cache. Save without compiling and Clean build
          stay available in the File menu and as shortcuts.
        </p>
        <Field>
          <FieldLabel htmlFor={`${id}-auto-compile`}>
            Compile after editing stops
          </FieldLabel>
          <NativeSelect
            id={`${id}-auto-compile`}
            value={String(compile.afterIdle)}
            onChange={(event) => {
              const afterIdle = autoCompileDelays.find(
                (seconds) => String(seconds) === event.target.value,
              );
              if (afterIdle !== undefined)
                setDraft("compile", { ...compile, afterIdle });
            }}
          >
            {autoCompileDelays.map((seconds) => (
              <NativeSelectOption key={seconds} value={seconds}>
                {seconds ? `After ${seconds}s idle` : "Off"}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <p className="text-muted-foreground text-xs">
          Saves and compiles once you stop typing. Builds count toward your
          plan’s usage limits, and pause if a limit is reached until you compile
          manually.
        </p>
      </ItemContent>
    </Item>
  );
}

const fontSizes = { min: 10, max: 24 };

function FontSizeField() {
  const { editor, setDraft } = useSettings((state) => ({
    editor: draftOf(state).editor,
    setDraft: state.setDraft,
  }));
  const id = useId();
  // What is being typed, which may not be a size yet.
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Field>
      <FieldLabel htmlFor={id}>Editor font size</FieldLabel>
      <Input
        id={id}
        type="number"
        min={fontSizes.min}
        max={fontSizes.max}
        value={typed ?? editor.fontSize}
        onBlur={() => setTyped(null)}
        onChange={(event) => {
          setTyped(event.target.value);
          const fontSize = event.target.valueAsNumber;
          if (
            Number.isInteger(fontSize) &&
            fontSize >= fontSizes.min &&
            fontSize <= fontSizes.max
          )
            setDraft("editor", { ...editor, fontSize });
        }}
      />
    </Field>
  );
}
