import { Search, Settings2, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import {
  compileEngines,
  type ConfigValue,
  ruleLevels,
  spellingLanguages,
} from "@texfolia/latex";
import { rulesByCode } from "@texfolia/lint";
import { Button } from "@ui-sdk/solid/button";
import {
  createDialogController,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/solid/field";
import { Input, InputClear, InputGroup } from "@ui-sdk/solid/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
} from "@ui-sdk/solid/number-input";
import { createParts } from "@ui-sdk/solid/primitive";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import {
  createMemo,
  createSignal,
  For,
  Match,
  onSettled,
  Show,
  Switch as Choose,
} from "solid-js";

import { appSidebarLinkClass } from "#/components/sidebar/app-sidebar";
import { SidebarItem, SidebarLabel } from "#/components/sidebar/sidebar-parts";
import { defaultCompileEngine } from "#/features/compile/engines";
import { defaultFormatSettings } from "#/features/editor/latex/format";
import {
  editorKeymapLabels,
  editorKeymaps,
} from "#/features/editor/keymaps/keymaps";
import { spellingLanguageLabels } from "#/features/editor/spelling/languages";
import type { Appearance } from "#/features/editor/themes/appearance";
import {
  catalogTheme,
  isThemeId,
  themeCatalog,
} from "#/features/editor/themes/themes";
import {
  isMainFileCandidate,
  projectMainFile,
} from "#/features/projects/main-file";
import { useProject } from "#/features/projects/project-provider";

import {
  searchSettings,
  type SettingEntry,
  type SettingScope,
} from "./settings-catalog";
import {
  autoCompileDelays,
  defaultSettings,
  editorFontSizes,
  editorLintDelays,
  type Settings,
} from "./settings.schema";
import { themePicker } from "./theme-picker";

export const createSettingsDialogController = () =>
  createDialogController<undefined>();
export type SettingsDialogController = ReturnType<
  typeof createSettingsDialogController
>;

const { Root: ThemePickerRoot, Option: ThemePickerOption } = createParts(
  themePicker,
  { root: "div", option: "button" },
);

type Option = { value: string; label: string };

const engineLabels: Record<(typeof compileEngines)[number], string> = {
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  lualatex: "LuaLaTeX",
};
const languageLabel = (language: (typeof spellingLanguages)[number]) =>
  language === "off" ? "Off" : spellingLanguageLabels[language];
const languageOptions: Option[] = spellingLanguages.map((value) => ({
  value,
  label: languageLabel(value),
}));
const engineOptions: Option[] = compileEngines.map((value) => ({
  value,
  label: engineLabels[value],
}));
const keymapOptions: Option[] = editorKeymaps.map((value) => ({
  value,
  label: editorKeymapLabels[value],
}));
const lintDelayOptions: Option[] = editorLintDelays.map((value) => ({
  value: String(value),
  label: value === 0 ? "Immediately" : `${value} ms`,
}));
const idleOptions: Option[] = autoCompileDelays.map((value) => ({
  value: String(value),
  label: value === 0 ? "Off" : `${value} s`,
}));
const tabcharOptions: Option[] = [
  { value: "space", label: "Spaces" },
  { value: "tab", label: "Tabs" },
];

const themeLabels: Record<string, string> = {
  system: "System",
  ...Object.fromEntries(themeCatalog.map((theme) => [theme.id, theme.name])),
};
const themeKey = (selection: Appearance["selection"]) =>
  selection.kind === "system" ? "system" : selection.id;
function themeSelection(key: string): Appearance["selection"] | null {
  if (key === "system") return { kind: "system" };
  return isThemeId(key) ? { kind: "theme", id: key } : null;
}
function themeColors(key: string) {
  const selection = themeSelection(key);
  const theme = catalogTheme(
    selection?.kind === "theme" ? selection.id : "githubLight",
  );
  return {
    "--theme-background": theme.settings.background,
    "--theme-foreground": theme.settings.foreground,
    "--theme-accent": theme.settings.caret ?? theme.settings.foreground,
  };
}

export function ProjectSettingsTrigger(props: {
  controller: SettingsDialogController;
}) {
  return (
    <SidebarItem>
      <DialogTrigger
        controller={props.controller}
        class={[
          appSidebarLinkClass,
          "h-8 justify-start border-0 bg-transparent font-normal in-data-collapsed:w-8",
        ]}
      >
        <Settings2 aria-hidden="true" />
        <SidebarLabel>Project settings</SidebarLabel>
      </DialogTrigger>
    </SidebarItem>
  );
}

export function ProjectSettingsDialog(props: {
  controller: SettingsDialogController;
}) {
  const project = useProject();
  const [scope, setScope] = createSignal<SettingScope>("project");
  const [query, setQuery] = createSignal("");

  return (
    <Dialog
      controller={props.controller}
      onOpenChange={(open) => {
        if (!open) project.session()?.preferences.previewTheme(null);
      }}
    >
      <DialogBackdrop />
      <DialogContent class="h-[min(42rem,calc(100dvh-2rem))] w-[min(60rem,calc(100%-2rem))] gap-0 overflow-hidden p-0">
        <SettingsBody
          scope={scope()}
          onScope={setScope}
          query={query()}
          onQuery={setQuery}
        />
      </DialogContent>
    </Dialog>
  );
}

function SettingsBody(props: {
  scope: SettingScope;
  onScope: (scope: SettingScope) => void;
  query: string;
  onQuery: (query: string) => void;
}) {
  const project = useProject();
  const [error, setError] = createSignal("");

  onSettled(() => project.holdConfig());

  return (
    <Tabs
      value={props.scope}
      onValueChange={(value) => {
        if (value === "user" || value === "project") props.onScope(value);
      }}
      class="min-h-0 flex-1"
    >
      <header class="border-border flex items-center gap-4 border-b px-4">
        <DialogTitle class="py-3 text-base font-semibold">Settings</DialogTitle>
        <DialogDescription class="sr-only">
          Project settings are saved in texfolia.toml and take precedence over
          your own.
        </DialogDescription>
        <TabsList aria-label="Settings for" class="self-end border-b-0">
          <TabsTab value="user">User</TabsTab>
          <TabsTab value="project">Project</TabsTab>
        </TabsList>
        <DialogClose aria-label="Close settings" class="ms-auto">
          <X aria-hidden="true" />
        </DialogClose>
      </header>
      <Show when={error()}>
        <p
          role="alert"
          class="border-border text-destructive border-b px-4 py-2 text-sm"
        >
          {error()}
        </p>
      </Show>
      <For each={["user", "project"] as const}>
        {(scope) => (
          <TabsPanel value={scope} class="flex min-h-0 flex-1 p-0">
            <ScopeSettings
              scope={scope}
              query={props.query}
              onQuery={props.onQuery}
              onError={setError}
            />
          </TabsPanel>
        )}
      </For>
    </Tabs>
  );
}

function ScopeSettings(props: {
  scope: SettingScope;
  query: string;
  onQuery: (query: string) => void;
  onError: (message: string) => void;
}) {
  const results = createMemo(() => searchSettings(props.scope, props.query));
  const [chosen, setChosen] = createSignal<string | null>(null);
  const selected = createMemo(() => {
    const sections = results();
    return (
      sections.find(({ section }) => section.id === chosen())?.section.id ??
      sections[0]?.section.id ??
      null
    );
  });

  return (
    <Tabs
      orientation="vertical"
      value={selected()}
      onValueChange={(value) => setChosen(value)}
      class="min-h-0 flex-1"
    >
      <aside class="border-border flex w-60 shrink-0 flex-col gap-3 border-e p-3">
        <Field>
          <FieldLabel class="sr-only">Search settings</FieldLabel>
          <InputGroup>
            <Search aria-hidden="true" class="text-muted-foreground size-4" />
            <Input
              type="search"
              placeholder="Search settings"
              value={props.query}
              onValueChange={(value) => props.onQuery(value)}
            />
            <InputClear aria-label="Clear search">
              <X aria-hidden="true" />
            </InputClear>
          </InputGroup>
        </Field>
        <TabsList
          aria-label={
            props.scope === "user" ? "User settings" : "Project settings"
          }
          class="border-e-0"
        >
          <For each={results()} keyed={(result) => result.section.id}>
            {(result) => (
              <TabsTab
                value={result().section.id}
                class="justify-between rounded-md border-e-0 data-selected:bg-muted"
              >
                {result().section.title}
                <Show when={props.query}>
                  <span class="text-muted-foreground text-xs">
                    {result().entries.length}
                  </span>
                </Show>
              </TabsTab>
            )}
          </For>
        </TabsList>
        <Show when={!results().length}>
          <p class="text-muted-foreground px-2 text-sm" role="status">
            No settings match.
          </p>
        </Show>
      </aside>
      <For each={results()} keyed={(result) => result.section.id}>
        {(result) => (
          <TabsPanel
            value={result().section.id}
            class="min-h-0 flex-1 overflow-y-auto p-6"
          >
            <h3 class="mb-4 text-lg font-semibold">
              {result().section.title}
            </h3>
            <div class="divide-divider grid divide-y">
              <For each={result().entries} keyed={(entry) => entry.id}>
                {(entry) => (
                  <div class="py-4 first:pt-0">
                    <Choose>
                      <Match when={props.scope === "user"}>
                        <UserSetting entry={entry()} onError={props.onError} />
                      </Match>
                      <Match when={props.scope === "project"}>
                        <ProjectSetting
                          entry={entry()}
                          onError={props.onError}
                        />
                      </Match>
                    </Choose>
                  </div>
                )}
              </For>
            </div>
          </TabsPanel>
        )}
      </For>
    </Tabs>
  );
}

function SettingSelect(props: {
  title: string;
  description: string;
  value: string;
  options: Option[];
  disabled?: boolean;
  onChange: (value: string) => void;
  footer?: JSX.Element;
}) {
  return (
    <Field disabled={props.disabled} class="grid gap-1.5">
      <FieldLabel class="font-medium">{props.title}</FieldLabel>
      <FieldDescription>{props.description}</FieldDescription>
      <Select
        items={props.options}
        value={props.value}
        onValueChange={(value) => {
          if (typeof value === "string" && value !== props.value)
            props.onChange(value);
        }}
      >
        <SelectTrigger class="w-64 justify-between">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <For each={props.options}>
            {(option) => (
              <SelectItem value={option.value}>{option.label}</SelectItem>
            )}
          </For>
        </SelectContent>
      </Select>
      {props.footer}
    </Field>
  );
}

function SettingSwitch(props: {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  footer?: JSX.Element;
}) {
  return (
    <Field disabled={props.disabled} class="grid gap-1.5">
      <div class="flex items-center gap-3">
        <Switch
          checked={props.checked}
          onCheckedChange={(checked) => props.onChange(checked)}
        >
          <SwitchThumb />
        </Switch>
        <FieldLabel class="font-medium">{props.title}</FieldLabel>
      </div>
      <FieldDescription>{props.description}</FieldDescription>
      {props.footer}
    </Field>
  );
}

function SettingNumber(props: {
  title: string;
  description: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  footer?: JSX.Element;
}) {
  return (
    <Field disabled={props.disabled} class="grid gap-1.5">
      <NumberInput
        value={props.value}
        min={props.min}
        max={props.max}
        step={1}
        onValueCommit={(value) => {
          if (value !== null && value !== props.value) props.onChange(value);
        }}
        class="grid gap-1.5"
      >
        <FieldLabel class="font-medium">{props.title}</FieldLabel>
        <FieldDescription>{props.description}</FieldDescription>
        <NumberInputGroup class="w-32">
          <NumberInputControl />
        </NumberInputGroup>
      </NumberInput>
      {props.footer}
    </Field>
  );
}

function useAccountSettings(onError: (message: string) => void) {
  const project = useProject();
  const [settings, setSettings] = createSignal<Settings>(defaultSettings);
  onSettled(() => {
    const store = project.session()?.preferences;
    if (!store) return;
    const sync = () => setSettings(store.saved());
    sync();
    return store.subscribe(sync);
  });
  return {
    settings,
    save(update: (current: Settings) => Settings) {
      const store = project.session()?.preferences;
      if (!store) return;
      onError("");
      store
        .save(update(store.saved()))
        .catch(() =>
          onError("Could not save your settings. Check your connection."),
        );
    },
  };
}

function UserSetting(props: {
  entry: SettingEntry;
  onError: (message: string) => void;
}) {
  const project = useProject();
  const account = useAccountSettings(props.onError);
  const settings = account.settings;
  const editor = (patch: Partial<Settings["editor"]>) =>
    account.save((current) => ({
      ...current,
      editor: { ...current.editor, ...patch },
    }));
  const compile = (patch: Partial<Settings["compile"]>) =>
    account.save((current) => ({
      ...current,
      compile: { ...current.compile, ...patch },
    }));
  const spelling = (patch: Partial<Settings["spelling"]>) =>
    account.save((current) => ({
      ...current,
      spelling: { ...current.spelling, ...patch },
    }));
  const overridden = (value: string | undefined) =>
    value === undefined ? undefined : (
      <p class="text-muted-foreground text-sm">
        This project's texfolia.toml sets {value}, which takes precedence here.
      </p>
    );

  return (
    <Choose>
      <Match when={props.entry.id === "appearance.theme"}>
        <ThemeSetting
          entry={props.entry}
          value={themeKey(settings().appearance.selection)}
          onPreview={(key) =>
            project
              .session()
              ?.preferences.previewTheme(key ? themeSelection(key) : null)
          }
          onChange={(key) => {
            const selection = themeSelection(key);
            if (selection)
              account.save((current) => ({
                ...current,
                appearance: { ...current.appearance, selection },
              }));
          }}
        />
      </Match>
      <Match when={props.entry.id === "editor.fontSize"}>
        <SettingNumber
          title={props.entry.title}
          description={props.entry.description}
          value={settings().editor.fontSize}
          min={editorFontSizes.min}
          max={editorFontSizes.max}
          onChange={(fontSize) => editor({ fontSize })}
        />
      </Match>
      <Match when={props.entry.id === "editor.keymap"}>
        <SettingSelect
          title={props.entry.title}
          description={props.entry.description}
          value={settings().editor.keymap}
          options={keymapOptions}
          onChange={(value) => {
            const keymap = editorKeymaps.find((key) => key === value);
            if (keymap) editor({ keymap });
          }}
        />
      </Match>
      <Match when={props.entry.id === "editor.wrapLines"}>
        <SettingSwitch
          title={props.entry.title}
          description={props.entry.description}
          checked={settings().editor.wrapLines}
          onChange={(wrapLines) => editor({ wrapLines })}
        />
      </Match>
      <Match when={props.entry.id === "editor.equationPreview"}>
        <SettingSwitch
          title={props.entry.title}
          description={props.entry.description}
          checked={settings().editor.equationPreview}
          onChange={(equationPreview) => editor({ equationPreview })}
        />
      </Match>
      <Match when={props.entry.id === "editor.lintDelay"}>
        <SettingSelect
          title={props.entry.title}
          description={props.entry.description}
          value={String(settings().editor.lintDelay)}
          options={lintDelayOptions}
          onChange={(value) => {
            const lintDelay = editorLintDelays.find(
              (delay) => String(delay) === value,
            );
            if (lintDelay !== undefined) editor({ lintDelay });
          }}
        />
      </Match>
      <Match when={props.entry.id === "compile.onSave"}>
        <SettingSwitch
          title={props.entry.title}
          description={props.entry.description}
          checked={settings().compile.onSave}
          onChange={(onSave) => compile({ onSave })}
        />
      </Match>
      <Match when={props.entry.id === "compile.fastPreview"}>
        <SettingSwitch
          title={props.entry.title}
          description={props.entry.description}
          checked={settings().compile.fastPreview}
          onChange={(fastPreview) => compile({ fastPreview })}
        />
      </Match>
      <Match when={props.entry.id === "compile.afterIdle"}>
        <SettingSelect
          title={props.entry.title}
          description={props.entry.description}
          value={String(settings().compile.afterIdle)}
          options={idleOptions}
          onChange={(value) => {
            const afterIdle = autoCompileDelays.find(
              (delay) => String(delay) === value,
            );
            if (afterIdle !== undefined) compile({ afterIdle });
          }}
        />
      </Match>
      <Match when={props.entry.id === "spelling.language"}>
        <SettingSelect
          title={props.entry.title}
          description={props.entry.description}
          value={settings().spelling.language}
          options={languageOptions}
          onChange={(value) => {
            const language = spellingLanguages.find((tag) => tag === value);
            if (language) spelling({ language });
          }}
          footer={overridden(
            project.toolchain?.spelling?.language &&
              languageLabel(project.toolchain.spelling.language),
          )}
        />
      </Match>
      <Match when={props.entry.id === "spelling.grammar"}>
        <SettingSwitch
          title={props.entry.title}
          description={props.entry.description}
          checked={settings().spelling.grammar}
          onChange={(grammar) => spelling({ grammar })}
          footer={overridden(
            project.toolchain?.spelling?.grammar === undefined
              ? undefined
              : project.toolchain.spelling.grammar
                ? "grammar checking on"
                : "grammar checking off",
          )}
        />
      </Match>
    </Choose>
  );
}

function ThemeSetting(props: {
  entry: SettingEntry;
  value: string;
  onPreview: (key: string | null) => void;
  onChange: (key: string) => void;
}) {
  const [preview, setPreview] = createSignal<string | null>(null);
  const shown = () => preview() ?? props.value;
  const titleId = "settings-theme-title";

  return (
    <div class="grid gap-3">
      <div class="grid gap-1.5">
        <h4 id={titleId} class="font-medium">
          {props.entry.title}
        </h4>
        <p class="text-muted-foreground text-sm">{props.entry.description}</p>
      </div>
      <div class="grid gap-4 md:grid-cols-[16rem_1fr]">
        <ThemePickerRoot
          aria-labelledby={titleId}
          value={props.value}
          labels={themeLabels}
          onValueChange={(key) => props.onChange(key)}
          onPreviewChange={(key) => {
            setPreview(key);
            props.onPreview(key);
          }}
          class="border-border grid max-h-72 gap-0.5 overflow-y-auto rounded-md border p-1"
        >
          <For each={Object.keys(themeLabels)}>
            {(key) => (
              <ThemePickerOption
                value={key}
                class="hover:bg-muted data-checked:bg-muted data-previewing:ring-ring flex h-8 items-center gap-2 rounded px-2 text-start text-sm outline-none focus-visible:ring-2 data-checked:font-medium data-previewing:ring-1"
              >
                <span
                  aria-hidden="true"
                  style={themeColors(key)}
                  class="border-border flex size-5 shrink-0 items-center justify-center rounded-sm border bg-(--theme-background) text-[10px] font-semibold text-(--theme-foreground)"
                >
                  Aa
                </span>
                {themeLabels[key]}
              </ThemePickerOption>
            )}
          </For>
        </ThemePickerRoot>
        <figure class="grid content-start gap-2">
          <pre
            style={themeColors(shown())}
            class="border-border overflow-x-auto rounded-md border bg-(--theme-background) p-3 font-mono text-xs leading-5 text-(--theme-foreground)"
          >
            <span class="text-(--theme-accent)">\section</span>
            {"{Introduction}\nLaTeX keeps "}
            <span class="text-(--theme-accent)">\emph</span>
            {"{content} apart from\n"}
            <span class="text-(--theme-accent)">\textbf</span>
            {"{presentation}. % a comment"}
          </pre>
          <figcaption class="text-muted-foreground text-sm" aria-live="polite">
            {preview() ? `Previewing ${themeLabels[shown()]}` : themeLabels[shown()]}
          </figcaption>
        </figure>
      </div>
    </div>
  );
}

function ProjectSetting(props: {
  entry: SettingEntry;
  onError: (message: string) => void;
}) {
  const project = useProject();
  const account = useAccountSettings(props.onError);
  const config = () => project.toolchain;
  const disabled = () => !project.state.canWrite;
  const write = (path: readonly string[], value: ConfigValue | undefined) => {
    props.onError("");
    project
      .editConfig(path, value)
      .catch((error: unknown) =>
        props.onError(
          error instanceof Error
            ? error.message
            : "Could not change texfolia.toml.",
        ),
      );
  };
  const source = (
    path: readonly string[],
    set: boolean,
    fallback: string,
  ): JSX.Element => (
    <div class="text-muted-foreground flex items-center gap-2 text-sm">
      <Show
        when={set}
        fallback={<span>Not set in texfolia.toml: {fallback}.</span>}
      >
        <span>
          Set in texfolia.toml as{" "}
          <code class="text-foreground">{path.join(".")}</code>.
        </span>
        <Button
          class="h-7 px-2"
          disabled={disabled()}
          onClick={() => write(path, undefined)}
        >
          Reset
        </Button>
      </Show>
    </div>
  );
  const fmtNumber = (key: "wraplen" | "tabsize", fallback: number) => (
    <SettingNumber
      title={props.entry.title}
      description={props.entry.description}
      value={config()?.fmt?.[key] ?? fallback}
      min={key === "wraplen" ? 1 : 0}
      max={key === "wraplen" ? 1000 : 255}
      disabled={disabled()}
      onChange={(value) => write(["fmt", key], value)}
      footer={source(
        ["fmt", key],
        config()?.fmt?.[key] !== undefined,
        `uses ${fallback}`,
      )}
    />
  );
  const fmtSwitch = (key: "wrap" | "format-tables", fallback: boolean) => (
    <SettingSwitch
      title={props.entry.title}
      description={props.entry.description}
      checked={config()?.fmt?.[key] ?? fallback}
      disabled={disabled()}
      onChange={(value) => write(["fmt", key], value)}
      footer={source(
        ["fmt", key],
        config()?.fmt?.[key] !== undefined,
        `${fallback ? "on" : "off"} by default`,
      )}
    />
  );
  const rule = () =>
    props.entry.id.startsWith("lint.rules.")
      ? rulesByCode.get(props.entry.id.slice("lint.rules.".length))
      : undefined;

  return (
    <Choose>
      <Match when={props.entry.id === "compile.main"}>
        {(() => {
          const candidates = createMemo(() =>
            [...project.paths().values()].filter(isMainFileCandidate).sort(),
          );
          const fallback = () =>
            projectMainFile(project.paths(), null)?.path ?? "main.tex";
          const set = () => config()?.compile?.main;
          return (
            <SettingSelect
              title={props.entry.title}
              description={props.entry.description}
              value={set() ?? ""}
              options={[
                { value: "", label: `Automatic (${fallback()})` },
                ...(set() && !candidates().includes(set()!)
                  ? [{ value: set()!, label: `${set()} (missing)` }]
                  : []),
                ...candidates().map((path) => ({ value: path, label: path })),
              ]}
              disabled={disabled()}
              onChange={(value) => write(["compile", "main"], value || undefined)}
              footer={source(
                ["compile", "main"],
                set() !== undefined,
                `compiles ${fallback()}`,
              )}
            />
          );
        })()}
      </Match>
      <Match when={props.entry.id === "compile.engine"}>
        <SettingSelect
          title={props.entry.title}
          description={props.entry.description}
          value={config()?.compile?.engine ?? defaultCompileEngine}
          options={engineOptions}
          disabled={disabled()}
          onChange={(value) => write(["compile", "engine"], value)}
          footer={source(
            ["compile", "engine"],
            config()?.compile?.engine !== undefined,
            `uses ${engineLabels[defaultCompileEngine]}`,
          )}
        />
      </Match>
      <Match when={props.entry.id === "spelling.language"}>
        <SettingSelect
          title={props.entry.title}
          description={props.entry.description}
          value={
            config()?.spelling?.language ??
            account.settings().spelling.language
          }
          options={languageOptions}
          disabled={disabled()}
          onChange={(value) => write(["spelling", "language"], value)}
          footer={source(
            ["spelling", "language"],
            config()?.spelling?.language !== undefined,
            `everyone uses their own setting; yours is ${languageLabel(account.settings().spelling.language)}`,
          )}
        />
      </Match>
      <Match when={props.entry.id === "spelling.grammar"}>
        <SettingSwitch
          title={props.entry.title}
          description={props.entry.description}
          checked={
            config()?.spelling?.grammar ?? account.settings().spelling.grammar
          }
          disabled={disabled()}
          onChange={(value) => write(["spelling", "grammar"], value)}
          footer={source(
            ["spelling", "grammar"],
            config()?.spelling?.grammar !== undefined,
            `everyone uses their own setting; yours is ${account.settings().spelling.grammar ? "on" : "off"}`,
          )}
        />
      </Match>
      <Match when={props.entry.id === "fmt.wrap"}>
        {fmtSwitch("wrap", true)}
      </Match>
      <Match when={props.entry.id === "fmt.wraplen"}>
        {fmtNumber("wraplen", defaultFormatSettings.width)}
      </Match>
      <Match when={props.entry.id === "fmt.tabsize"}>
        {fmtNumber("tabsize", defaultFormatSettings.indent)}
      </Match>
      <Match when={props.entry.id === "fmt.tabchar"}>
        <SettingSelect
          title={props.entry.title}
          description={props.entry.description}
          value={config()?.fmt?.tabchar ?? "space"}
          options={tabcharOptions}
          disabled={disabled()}
          onChange={(value) => write(["fmt", "tabchar"], value)}
          footer={source(
            ["fmt", "tabchar"],
            config()?.fmt?.tabchar !== undefined,
            "uses spaces",
          )}
        />
      </Match>
      <Match when={props.entry.id === "fmt.format-tables"}>
        {fmtSwitch("format-tables", false)}
      </Match>
      <Match when={rule()}>
        {(meta) => (
          <SettingSelect
            title={props.entry.title}
            description={props.entry.description}
            value={config()?.lint?.rules?.[meta().code] ?? "default"}
            options={[
              { value: "default", label: `Default (${meta().level})` },
              ...ruleLevels.map((level) => ({ value: level, label: level })),
            ]}
            disabled={disabled()}
            onChange={(value) =>
              write(
                ["lint", "rules", meta().code],
                value === "default" ? undefined : value,
              )
            }
          />
        )}
      </Match>
    </Choose>
  );
}
