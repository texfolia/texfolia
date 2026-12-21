<script lang="ts">
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import {
    editorKeymapLabels,
    editorKeymaps,
  } from "#lib/editor/keymaps/keymaps.ts";
  import {
    spellingLanguageLabels,
    spellingLanguages,
  } from "#lib/editor/spelling/languages.ts";
  import {
    autoCompileDelays,
    editorFontSizes,
    editorLintDelays,
    type Settings,
  } from "#lib/settings/settings.schema.ts";

  let {
    section = "editor",
    initialSettings,
    onSettingsChange,
  }: {
    section?: "editor" | "compile" | "spelling";
    initialSettings: Settings;
    onSettingsChange?: (next: Settings) => void;
  } = $props();

  let localOverride = $state.raw<Settings | undefined>(undefined);
  let error = $state("");

  const settings = $derived(localOverride ?? initialSettings);

  $effect(() => {
    void initialSettings;
    localOverride = undefined;
  });

  const title = $derived(
    section === "compile"
      ? "Compile"
      : section === "spelling"
        ? "Spelling and grammar"
        : "Editor",
  );

  const description = $derived(
    section === "compile"
      ? "Choose how your documents build and update."
      : section === "spelling"
        ? "Choose a dictionary and configure grammar checks."
        : "Customize how you write and navigate your documents.",
  );

  const keymapOptions = editorKeymaps.map((value) => ({
    value,
    label: editorKeymapLabels[value],
  }));

  const lintDelayOptions = editorLintDelays.map((value) => ({
    value: String(value),
    label: value === 0 ? "Immediately" : `${value} ms`,
  }));

  const idleOptions = autoCompileDelays.map((value) => ({
    value: String(value),
    label: value === 0 ? "Off" : `${value} s`,
  }));

  const languageOptions = spellingLanguages.map((value) => ({
    value,
    label: value === "off" ? "Off" : spellingLanguageLabels[value],
  }));

  async function savePatch(patch: Partial<Settings>) {
    error = "";
    try {
      const res = await fetch("/api/account/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        error = "Could not save your settings. Check your connection.";
        return;
      }
      const payload = (await res.json()) as { settings?: Settings };
      if (payload.settings) {
        localOverride = payload.settings;
        onSettingsChange?.(payload.settings);
      }
    } catch {
      error = "Could not save your settings. Check your connection.";
    }
  }

  function updateEditor(patch: Partial<Settings["editor"]>) {
    const next = { ...settings.editor, ...patch };
    const updated = { ...settings, editor: next };
    localOverride = updated;
    onSettingsChange?.(updated);
    void savePatch({ editor: next });
  }

  function updateCompile(patch: Partial<Settings["compile"]>) {
    const next = { ...settings.compile, ...patch };
    const updated = { ...settings, compile: next };
    localOverride = updated;
    onSettingsChange?.(updated);
    void savePatch({ compile: next });
  }

  function updateSpelling(patch: Partial<Settings["spelling"]>) {
    const next = { ...settings.spelling, ...patch };
    const updated = { ...settings, spelling: next };
    localOverride = updated;
    onSettingsChange?.(updated);
    void savePatch({ spelling: next });
  }
</script>

<div class="@container mx-auto w-full max-w-[52rem] text-sm">
  <h1 class="text-2xl font-medium tracking-tight">{title}</h1>
  <p class="text-muted-foreground mt-1.5 mb-9 text-sm">{description}</p>

  {#if error}
    <p
      role="alert"
      class="border-border text-destructive mb-4 border-b pb-2 text-sm"
    >
      {error}
    </p>
  {/if}

  <div class="border-divider divide-divider grid divide-y border-t">
    {#if section === "compile"}
      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Compile on save
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            Compile the main document each time you save.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Switch
              checked={settings.compile.onSave}
              aria-label="Compile on save"
              onCheckedChange={(checked) => updateCompile({ onSave: checked })}
            />
          </div>
        </Field.Root>
      </div>

      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Fast PDF preview
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            Show a quick single-pass PDF first, and finish references in the
            background.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Switch
              checked={settings.compile.fastPreview}
              aria-label="Fast PDF preview"
              onCheckedChange={(checked) =>
                updateCompile({ fastPreview: checked })}
            />
          </div>
        </Field.Root>
      </div>

      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Compile after inactivity
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            Save and compile after you stop typing for a while.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Select.Root
              items={idleOptions}
              value={String(settings.compile.afterIdle)}
              onValueChange={(next) => {
                if (!next) return;
                const parsed = Number(next) as Settings["compile"]["afterIdle"];
                if (parsed !== settings.compile.afterIdle) {
                  updateCompile({ afterIdle: parsed });
                }
              }}
            >
              <Select.Trigger
                aria-label="Compile after inactivity"
                class="w-48 max-w-full justify-between"
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {#each idleOptions as option (option.value)}
                  <Select.Item value={option.value} label={option.label}>
                    {option.label}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          </div>
        </Field.Root>
      </div>
    {:else if section === "spelling"}
      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Language
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            The language prose is checked in, for projects that don't set one.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Select.Root
              items={languageOptions}
              value={settings.spelling.language}
              onValueChange={(next) => {
                if (next && next !== settings.spelling.language) {
                  updateSpelling({
                    language: next as Settings["spelling"]["language"],
                  });
                }
              }}
            >
              <Select.Trigger
                aria-label="Language"
                class="w-48 max-w-full justify-between"
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {#each languageOptions as option (option.value)}
                  <Select.Item value={option.value} label={option.label}>
                    {option.label}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          </div>
        </Field.Root>
      </div>

      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Check grammar
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            Check grammar as well as spelling, for projects that don't set it.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Switch
              checked={settings.spelling.grammar}
              aria-label="Check grammar"
              onCheckedChange={(checked) =>
                updateSpelling({ grammar: checked })}
            />
          </div>
        </Field.Root>
      </div>
    {:else}
      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Font size
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            The source editor's text size, in pixels.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Input
              type="number"
              size="sm"
              min={editorFontSizes.min}
              max={editorFontSizes.max}
              step="1"
              aria-label="Font size"
              value={String(settings.editor.fontSize)}
              onchange={(event: Event) => {
                const target = event.currentTarget as HTMLInputElement;
                const value = Number.parseInt(target.value, 10);
                if (
                  !Number.isNaN(value) &&
                  value >= editorFontSizes.min &&
                  value <= editorFontSizes.max &&
                  value !== settings.editor.fontSize
                ) {
                  updateEditor({ fontSize: value });
                }
              }}
              class="w-24 tabular-nums"
            />
          </div>
        </Field.Root>
      </div>

      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Keymap
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            Key bindings for the source editor, such as Vim or Emacs.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Select.Root
              items={keymapOptions}
              value={settings.editor.keymap}
              onValueChange={(next) => {
                if (next && next !== settings.editor.keymap) {
                  updateEditor({
                    keymap: next as Settings["editor"]["keymap"],
                  });
                }
              }}
            >
              <Select.Trigger
                aria-label="Keymap"
                class="w-48 max-w-full justify-between"
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {#each keymapOptions as option (option.value)}
                  <Select.Item value={option.value} label={option.label}>
                    {option.label}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          </div>
        </Field.Root>
      </div>

      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Wrap long lines
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            Wrap lines at the edge of the editor instead of scrolling.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Switch
              checked={settings.editor.wrapLines}
              aria-label="Wrap long lines"
              onCheckedChange={(checked) =>
                updateEditor({ wrapLines: checked })}
            />
          </div>
        </Field.Root>
      </div>

      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Inline equation preview
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            Show rendered math next to the equation under the cursor.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Switch
              checked={settings.editor.equationPreview}
              aria-label="Inline equation preview"
              onCheckedChange={(checked) =>
                updateEditor({ equationPreview: checked })}
            />
          </div>
        </Field.Root>
      </div>

      <div class="py-3.5">
        <Field.Root
          class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
        >
          <Field.Label class="font-medium @lg:col-start-1 @lg:row-start-1">
            Lint delay
          </Field.Label>
          <Field.Description
            class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
          >
            How long to wait after typing before updating problems.
          </Field.Description>
          <div
            class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
          >
            <Select.Root
              items={lintDelayOptions}
              value={String(settings.editor.lintDelay)}
              onValueChange={(next) => {
                if (!next) return;
                const parsed = Number(next) as Settings["editor"]["lintDelay"];
                if (parsed !== settings.editor.lintDelay) {
                  updateEditor({ lintDelay: parsed });
                }
              }}
            >
              <Select.Trigger
                aria-label="Lint delay"
                class="w-48 max-w-full justify-between"
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {#each lintDelayOptions as option (option.value)}
                  <Select.Item value={option.value} label={option.label}>
                    {option.label}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          </div>
        </Field.Root>
      </div>
    {/if}
  </div>
</div>
