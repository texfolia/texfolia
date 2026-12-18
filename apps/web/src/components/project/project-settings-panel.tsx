import { Search, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import {
  compileEngines,
  type ConfigValue,
  ruleLevels,
  spellingLanguages,
} from "@texfolia/latex";
import { rulesByCode } from "@texfolia/lint";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/solid/field";
import { Input, InputClear, InputGroup } from "@ui-sdk/solid/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
} from "@ui-sdk/solid/number-input";
import {
  Select,
  SelectContent,
  SelectList,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { defaultCompileEngine } from "~/lib/compile/engines";
import {
  editorKeymapLabels,
  editorKeymaps,
} from "~/lib/editor/keymaps/keymaps";
import { defaultFormatSettings } from "~/lib/editor/latex/format";
import { spellingLanguageLabels } from "~/lib/editor/spelling/languages";
import { isMainFileCandidate, projectMainFile } from "~/lib/projects/main-file";
import {
  searchSettings,
  type SettingEntry,
  type SettingScope,
} from "~/lib/settings/settings-catalog";
import {
  autoCompileDelays,
  defaultSettings,
  editorFontSizes,
  editorLintDelays,
  type Settings,
} from "~/lib/settings/settings.schema";
import { useProject } from "~/providers/project-provider";

type Binding<T> = { get: () => T; set: (next: T) => void };
type Option<T extends string | number> = { value: T; label: string };

const engineLabels: Record<(typeof compileEngines)[number], string> = {
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  lualatex: "LuaLaTeX",
};
const languageLabel = (language: (typeof spellingLanguages)[number]) =>
  language === "off" ? "Off" : spellingLanguageLabels[language];
const languageOptions = spellingLanguages.map((value) => ({
  value,
  label: languageLabel(value),
}));
const engineOptions = compileEngines.map((value) => ({
  value,
  label: engineLabels[value],
}));
const keymapOptions = editorKeymaps.map((value) => ({
  value,
  label: editorKeymapLabels[value],
}));
const lintDelayOptions = editorLintDelays.map((value) => ({
  value,
  label: value === 0 ? "Immediately" : `${value} ms`,
}));
const idleOptions = autoCompileDelays.map((value) => ({
  value,
  label: value === 0 ? "Off" : `${value} s`,
}));
const tabcharOptions: Option<"space" | "tab">[] = [
  { value: "space", label: "Spaces" },
  { value: "tab", label: "Tabs" },
];

export function ProjectSettingsPanel() {
  const [query, setQuery] = createSignal("");
  const [error, setError] = createSignal("");
  const account = useAccountSettings(setError);
  return (
    <Tabs defaultValue="project" class="h-full min-h-0 flex-1 overflow-hidden">
      <header class="border-border flex items-center gap-2 border-b px-3 sm:gap-4 sm:px-4">
        <h2 class="py-2.5 text-sm font-semibold">Settings</h2>
        <p class="sr-only">
          Project settings are saved in texfolia.toml and take precedence over
          your own.
        </p>
        <TabsList aria-label="Settings for" class="self-end border-b-0">
          <TabsTab value="user">User</TabsTab>
          <TabsTab value="project">Project</TabsTab>
        </TabsList>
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
          <TabsPanel value={scope} class="flex min-h-0 min-w-0 flex-1 p-0">
            <ScopeSettings
              scope={scope}
              query={query()}
              onQuery={setQuery}
              account={account}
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
  account: Account;
  query: string;
  onQuery: (query: string) => void;
  onError: (message: string) => void;
}) {
  const project = useProject();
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
      orientation={project.compact() ? "horizontal" : "vertical"}
      value={selected()}
      onValueChange={(value) => setChosen(value)}
      class="min-h-0 min-w-0 flex-1"
    >
      <aside class="border-border flex min-w-0 shrink-0 flex-col gap-2 border-b p-3 md:w-60 md:gap-3 md:border-e md:border-b-0">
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
          class="gap-1 overflow-x-auto border-e-0 border-b-0"
        >
          <For each={results()} keyed={(result) => result.section.id}>
            {(result) => (
              <TabsTab
                value={result().section.id}
                class="data-selected:bg-muted shrink-0 justify-between rounded-md border-e-0 border-b-0 whitespace-nowrap"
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
            class="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 md:p-6"
          >
            <h3 class="mb-4 text-lg font-semibold">{result().section.title}</h3>
            <div class="divide-divider grid divide-y">
              <For each={result().entries} keyed={(entry) => entry.id}>
                {(entry) => (
                  <div class="py-4 first:pt-0">
                    <SettingRow
                      entry={entry()}
                      account={props.account}
                      onError={props.onError}
                    />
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

function useAccountSettings(onError: (message: string) => void) {
  const project = useProject();
  const [settings, setSettings] = createSignal<Settings>(defaultSettings);
  onSettled(() => {
    const store = project.session()?.preferences;
    if (!store) return;
    const sync = () => setSettings(store.get());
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
        .save(update(store.get()))
        .catch(() =>
          onError("Could not save your settings. Check your connection."),
        );
    },
  };
}

type Account = ReturnType<typeof useAccountSettings>;

function select<T extends string | number>(
  { get, set }: Binding<T>,
  options: Option<T>[],
) {
  return (
    <Select
      items={options}
      value={get()}
      onValueChange={(next) => {
        if (next !== null && next !== get()) set(next);
      }}
    >
      <SelectTrigger class="w-full max-w-64 justify-between">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectList />
      </SelectContent>
    </Select>
  );
}

function number({ get, set }: Binding<number>, min: number, max: number) {
  const commit = (next: number | null) => {
    if (next !== null && next !== get()) set(next);
  };
  return (
    <NumberInput
      value={get()}
      min={min}
      max={max}
      step={1}
      onValueChange={(next, details) => {
        if (details.source === "agent") commit(next);
      }}
      onValueCommit={commit}
    >
      <NumberInputGroup class="w-32">
        <NumberInputControl />
      </NumberInputGroup>
    </NumberInput>
  );
}

function toggle({ get, set }: Binding<boolean>) {
  return (
    <Switch
      class="col-start-1 row-start-1"
      checked={get()}
      onCheckedChange={set}
    >
      <SwitchThumb />
    </Switch>
  );
}

function SettingRow(props: {
  entry: SettingEntry;
  account: Account;
  onError: (message: string) => void;
}) {
  const project = useProject();
  const { id, scope } = props.entry;
  const shared = scope === "project";
  const disabled = () => shared && !project.state.canWrite;
  const settings = props.account.settings;

  function preference<K extends keyof Settings, P extends keyof Settings[K]>(
    group: K,
    key: P,
  ): Binding<Settings[K][P]> {
    return {
      get: () => settings()[group][key],
      set: (value) =>
        props.account.save((current) => ({
          ...current,
          [group]: { ...current[group], [key]: value },
        })),
    };
  }

  function write(value?: ConfigValue) {
    props.onError("");
    project
      .editConfig(id.split("."), value)
      .catch((error: unknown) =>
        props.onError(
          error instanceof Error
            ? error.message
            : "Could not change texfolia.toml.",
        ),
      );
  }

  const config = () => project.toolchain;
  const grammar = () => config()?.spelling?.grammar;
  const language = () => config()?.spelling?.language;
  const spelling = () => settings().spelling;

  function userControl() {
    switch (id) {
      case "editor.fontSize":
        return number(
          preference("editor", "fontSize"),
          editorFontSizes.min,
          editorFontSizes.max,
        );
      case "editor.keymap":
        return select(preference("editor", "keymap"), keymapOptions);
      case "editor.wrapLines":
        return toggle(preference("editor", "wrapLines"));
      case "editor.equationPreview":
        return toggle(preference("editor", "equationPreview"));
      case "editor.lintDelay":
        return select(preference("editor", "lintDelay"), lintDelayOptions);
      case "compile.onSave":
        return toggle(preference("compile", "onSave"));
      case "compile.fastPreview":
        return toggle(preference("compile", "fastPreview"));
      case "compile.afterIdle":
        return select(preference("compile", "afterIdle"), idleOptions);
      case "spelling.language":
        return select(preference("spelling", "language"), languageOptions);
      case "spelling.grammar":
        return toggle(preference("spelling", "grammar"));
    }
  }

  function override() {
    if (id === "spelling.language") {
      const value = language();
      if (value) return languageLabel(value);
    }
    if (id === "spelling.grammar" && grammar() !== undefined)
      return grammar() ? "grammar checking on" : "grammar checking off";
  }

  function projectControl() {
    const fmt = () => config()?.fmt;
    const own = (label: string) =>
      `everyone uses their own setting; yours is ${label}`;
    switch (id) {
      case "compile.main": {
        const main = () => config()?.compile?.main;
        const automatic = () =>
          projectMainFile(project.paths(), null)?.path ?? "main.tex";
        const options = createMemo(() => {
          const paths = [...project.paths().values()]
            .filter(isMainFileCandidate)
            .sort();
          const current = main();
          return [
            { value: "", label: `Automatic (${automatic()})` },
            ...(current && !paths.includes(current)
              ? [{ value: current, label: `${current} (missing)` }]
              : []),
            ...paths.map((path) => ({ value: path, label: path })),
          ];
        });
        return configured(
          main,
          () => "",
          () => `compiles ${automatic()}`,
          (field) =>
            select(
              { ...field, set: (value) => write(value || undefined) },
              options(),
            ),
        );
      }
      case "compile.engine":
        return configured(
          () => config()?.compile?.engine,
          () => defaultCompileEngine,
          () => `uses ${engineLabels[defaultCompileEngine]}`,
          (field) => select(field, engineOptions),
        );
      case "spelling.language":
        return configured(
          language,
          () => spelling().language,
          () => own(languageLabel(spelling().language)),
          (field) => select(field, languageOptions),
        );
      case "spelling.grammar":
        return configured(
          grammar,
          () => spelling().grammar,
          () => own(spelling().grammar ? "on" : "off"),
          toggle,
        );
      case "fmt.wrap":
        return configured(
          () => fmt()?.wrap,
          () => true,
          () => "on by default",
          toggle,
        );
      case "fmt.format-tables":
        return configured(
          () => fmt()?.["format-tables"],
          () => false,
          () => "off by default",
          toggle,
        );
      case "fmt.wraplen":
      case "fmt.tabsize": {
        const width = id === "fmt.wraplen";
        const fallback = width
          ? defaultFormatSettings.width
          : defaultFormatSettings.indent;
        return configured(
          () => fmt()?.[width ? "wraplen" : "tabsize"],
          () => fallback,
          () => `uses ${fallback}`,
          (field) => number(field, width ? 1 : 0, width ? 1000 : 255),
        );
      }
      case "fmt.tabchar":
        return configured(
          () => fmt()?.tabchar,
          () => "space",
          () => "uses spaces",
          (field) => select(field, tabcharOptions),
        );
      default: {
        const rule = rulesByCode.get(id.slice("lint.rules.".length));
        if (!rule) return null;
        return select(
          {
            get: () => config()?.lint?.rules?.[rule.code] ?? "default",
            set: (value) => write(value === "default" ? undefined : value),
          },
          [
            { value: "default", label: `Default (${rule.level})` },
            ...ruleLevels.map((value) => ({ value, label: value })),
          ],
        );
      }
    }
  }

  function configured<T extends ConfigValue>(
    value: () => T | undefined,
    defaultValue: () => T,
    fallback: () => string,
    render: (field: Binding<T>) => JSX.Element,
  ) {
    return (
      <>
        {render({ get: () => value() ?? defaultValue(), set: write })}
        <div class="text-muted-foreground col-span-full flex items-center gap-2 text-sm">
          <Show
            when={value() !== undefined}
            fallback={<span>Not set in texfolia.toml: {fallback()}.</span>}
          >
            <span>
              Set in texfolia.toml as <code class="text-foreground">{id}</code>.
            </span>
            <Button
              variant="outline"
              class="h-7 px-2"
              disabled={disabled()}
              onClick={() => write()}
            >
              Reset
            </Button>
          </Show>
        </div>
      </>
    );
  }

  if (id === "appearance.theme")
    return (
      <div class="grid justify-items-start gap-1.5">
        <p class="font-medium">{props.entry.title}</p>
        <p class="text-muted-foreground">{props.entry.description}</p>
        <Button
          variant="outline"
          render={(link) => (
            <a {...link} href="/settings/appearance">
              {link.children}
            </a>
          )}
        >
          Open appearance settings
        </Button>
      </div>
    );
  return (
    <Field
      disabled={disabled()}
      class="grid items-center gap-x-3 gap-y-1.5 has-[[data-slot=switch]]:grid-cols-[auto_1fr]"
    >
      <FieldLabel class="font-medium">{props.entry.title}</FieldLabel>
      <FieldDescription class="col-span-full">
        {props.entry.description}
      </FieldDescription>
      {shared ? projectControl() : userControl()}
      <Show when={!shared && override()}>
        {(value) => (
          <p class="text-muted-foreground col-span-full text-sm">
            This project's texfolia.toml sets {value()}, which takes precedence
            here.
          </p>
        )}
      </Show>
    </Field>
  );
}
