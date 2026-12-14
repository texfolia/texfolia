import { Check, Palette } from "@lucide/solid";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
} from "@ui-sdk/solid/color-picker";
import { createParts } from "@ui-sdk/solid/primitive";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  copyPalette,
  customDefinition,
  lowContrast,
  selectedTheme,
  themeLimit,
  type Appearance,
  type CustomTheme,
} from "~/features/editor/themes/appearance";
import { useTheme } from "~/features/editor/themes/theme-provider";
import {
  contrast,
  isThemeId,
  themeCatalog,
  type ThemeDefinition,
} from "~/features/editor/themes/themes";

import { themePicker } from "./theme-picker";

import styles from "~/styles/appearance.module.css";

const { Root: Picker, Option } = createParts(themePicker, {
  root: "div",
  option: "button",
});
const colors = {
  background: "Background",
  foreground: "Text",
  accent: "Accent",
  syntax: "Commands",
};
type Channel = keyof typeof colors;
const channels = Object.keys(colors) as Channel[];

function sample(theme: ThemeDefinition) {
  const { background, foreground, caret, syntax } = theme.settings;
  return {
    "--sample-bg": background,
    "--sample-fg": foreground,
    "--sample-accent":
      caret &&
      (theme.id.startsWith("custom-") || contrast(caret, background) >= 4.5)
        ? caret
        : foreground,
    "--sample-syntax": syntax,
  };
}

function ThemeSample(props: { theme: ThemeDefinition }) {
  return (
    <div class={styles.sample} style={sample(props.theme)} aria-hidden="true">
      <div class="flex items-center gap-2 border-b border-current/15 px-3 py-2 text-xs">
        <span class="size-2 rounded-full bg-(--sample-accent)" />{" "}
        <span class="shrink-0">main.tex</span>
        <span class="ms-auto truncate">{props.theme.name}</span>
      </div>
      <code class="block px-3 py-4 text-xs leading-6">
        <span class="text-(--sample-syntax)">\section</span>
        {"{Introduction}"}
        <br />
        Let <span class="text-(--sample-accent)">$x^2 + y^2 = 1$</span>.<br />
        <span class="text-(--sample-syntax)">\emph</span>
        {"{Proof.}"}
      </code>
    </div>
  );
}

function PaletteEditor(props: {
  initial: CustomTheme;
  existing: boolean;
  busy: boolean;
  onSave: (value: CustomTheme) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = createSignal(props.initial);
  const [channel, setChannel] = createSignal<Channel>("accent");
  const [confirm, setConfirm] = createSignal(false);
  const invalid = () => lowContrast(draft());
  const label = () => colors[channel()];
  return (
    <div class="grid min-w-0 gap-4">
      <label class="grid gap-2 font-medium">
        Theme name
        <Input
          value={draft().name}
          maxlength={40}
          onValueChange={(name) => setDraft((prev) => ({ ...prev, name }))}
        />
      </label>
      <div class={styles.columns}>
        <div class="grid content-start gap-3">
          <div class="grid grid-cols-2 gap-1.5">
            <For each={channels}>
              {(key) => (
                <Button
                  variant="outline"
                  aria-pressed={channel() === key ? "true" : "false"}
                  class={styles.channel}
                  onClick={() => setChannel(key)}
                >
                  <span
                    aria-hidden="true"
                    class="border-control size-3.5 shrink-0 rounded-full border"
                    style={{ background: draft()[key] }}
                  />
                  {colors[key]}
                </Button>
              )}
            </For>
          </div>
          <ColorPicker
            aria-label={`${label()} color`}
            format="hex"
            value={draft()[channel()]}
            onValueChange={(value, details) => {
              if (!/^#[0-9a-f]{6}$/i.test(value)) {
                details.cancel();
                return;
              }
              const key = channel();
              setDraft((prev) => ({ ...prev, [key]: value }));
            }}
            class="w-full"
          >
            <ColorPickerArea class="h-32">
              <ColorPickerAreaThumb />
            </ColorPickerArea>
            <ColorPickerSlider channel="hue">
              <ColorPickerSliderThumb />
            </ColorPickerSlider>
            <div>
              <ColorPickerSwatch />
              <ColorPickerInput
                aria-label={`${label()} hex`}
                class="min-w-0 flex-1 font-mono"
              />
            </div>
          </ColorPicker>
        </div>
        <div class="grid content-start gap-3">
          <ThemeSample theme={customDefinition(draft())} />
          <p class="text-muted-foreground text-xs leading-5" role="status">
            <Show
              when={invalid()}
              fallback="All colors meet the 4.5∶1 contrast minimum."
            >
              {(key) => (
                <>
                  {colors[key()]} contrast is{" "}
                  {contrast(draft()[key()], draft().background).toFixed(2)}∶1.
                  Adjust it or the background to reach 4.5∶1.
                </>
              )}
            </Show>
          </p>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2">
        <Show when={props.existing}>
          <Button
            class="me-auto"
            variant="destructive"
            disabled={props.busy}
            onClick={() => (confirm() ? props.onDelete() : setConfirm(true))}
          >
            {confirm() ? "Confirm delete" : "Delete theme"}
          </Button>
        </Show>
        <Button variant="ghost" disabled={props.busy} onClick={props.onCancel}>
          Cancel
        </Button>
        <Button
          disabled={props.busy || !!invalid() || !draft().name.trim()}
          onClick={() => props.onSave(draft())}
        >
          Save theme
        </Button>
      </div>
    </div>
  );
}

export function ThemeSetting() {
  const { store, dark, theme, appearance, preview } = useTheme();
  const [draft, setDraft] = createSignal<CustomTheme>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const custom = createMemo(() => appearance().customThemes ?? []);
  const options = createMemo(() => [
    {
      key: "system",
      name: "System",
      definition: selectedTheme({ kind: "system" }, dark()),
    },
    ...custom().map((item) => ({
      key: item.id,
      name: item.name,
      definition: customDefinition(item),
    })),
    ...themeCatalog.map((item) => ({
      key: item.id,
      name: item.name,
      definition: item,
    })),
  ]);
  const labels = createMemo(() =>
    Object.fromEntries(options().map((o) => [o.key, o.name])),
  );
  const current = () => {
    const selection = appearance().selection;
    return selection.kind === "system" ? "system" : selection.id;
  };
  const active = () => custom().find((item) => item.id === current());
  onSettled(() => () => preview(undefined));

  async function save(next: Appearance) {
    const account = store();
    if (!account || busy()) return;
    preview(undefined);
    setBusy(true);
    setError("");
    try {
      await account.save({ ...account.get(), appearance: next });
      setDraft(undefined);
    } catch {
      setError(
        "Could not save your theme. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  function select(key: string) {
    const item = custom().find((t) => t.id === key);
    const selection: Appearance["selection"] = item
      ? { kind: "custom", id: item.id }
      : isThemeId(key)
        ? { kind: "theme", id: key }
        : { kind: "system" };
    void save({ ...appearance(), selection });
  }

  function update(item: CustomTheme) {
    const name = item.name.trim().toLowerCase();
    if (
      options().some((o) => o.key !== item.id && o.name.toLowerCase() === name)
    ) {
      setError("Choose a different theme name.");
      return;
    }
    const customThemes = [...custom().filter((t) => t.id !== item.id), item];
    void save({
      ...appearance(),
      selection: { kind: "custom", id: item.id },
      customThemes,
    });
  }

  return (
    <div class={styles.root}>
      <Show
        when={draft()}
        keyed
        fallback={
          <div class={styles.columns}>
            <Picker
              aria-label="Theme"
              value={current()}
              labels={labels()}
              onValueChange={select}
              onPreviewChange={(key) =>
                preview(options().find((item) => item.key === key)?.definition)
              }
              class={styles.list}
            >
              <For each={options()} keyed={(option) => option.key}>
                {(option) => (
                  <Option value={option().key} class={styles.option}>
                    <span
                      aria-hidden="true"
                      class={styles.swatch}
                      style={sample(option().definition)}
                    >
                      Aa
                    </span>
                    <span class="min-w-0 truncate">{option().name}</span>
                    <Show when={current() === option().key}>
                      <Check
                        aria-hidden="true"
                        class="ms-auto size-4 shrink-0"
                      />
                    </Show>
                  </Option>
                )}
              </For>
            </Picker>
            <div class="grid min-w-0 content-start gap-3">
              <ThemeSample theme={theme()} />
              <p class="text-muted-foreground text-xs leading-5">
                Your theme applies to Projects, Settings and the editor.
              </p>
              <Button
                variant="outline"
                class="justify-self-start"
                disabled={
                  busy() ||
                  !store() ||
                  (!active() && custom().length >= themeLimit)
                }
                onClick={() => {
                  preview(undefined);
                  setError("");
                  setDraft(
                    active() ??
                      copyPalette(
                        selectedTheme(appearance().selection, dark(), custom()),
                      ),
                  );
                }}
              >
                <Palette aria-hidden="true" />
                {active() ? "Edit theme" : "Customize theme"}
              </Button>
              <Show when={custom().length >= themeLimit}>
                <p class="text-muted-foreground text-xs">
                  Delete a custom theme to make room for another.
                </p>
              </Show>
            </div>
          </div>
        }
      >
        {(item) => (
          <PaletteEditor
            initial={item}
            existing={custom().some((t) => t.id === item.id)}
            busy={busy()}
            onCancel={() => {
              setDraft(undefined);
              setError("");
            }}
            onSave={update}
            onDelete={() =>
              void save({
                ...appearance(),
                selection: { kind: "system" },
                customThemes: custom().filter((t) => t.id !== item.id),
              })
            }
          />
        )}
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
    </div>
  );
}
