import type { JSX } from "@solidjs/web";
import {
  compileEngines,
  type ConfigValue,
  ruleLevels,
  spellingLanguages,
} from "@texfolia/latex";
import { rulesByCode } from "@texfolia/lint";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/solid/field";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { createMemo, createSignal, Show } from "solid-js";

import {
  ColorSchemeControl,
  ThemeControl,
  type AppearanceControls,
} from "~/components/settings/appearance-page";
import { Button } from "~/components/ui/button";
import { NumberField } from "~/components/ui/number-field";
import {
  Select,
  SelectContent,
  SelectList,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { defaultCompileEngine } from "~/lib/compile/engines";
import {
  editorKeymapLabels,
  editorKeymaps,
} from "~/lib/editor/keymaps/keymaps";
import { defaultFormatSettings } from "~/lib/editor/latex/format";
import { spellingLanguageLabels } from "~/lib/editor/spelling/languages";
import { isMainFileCandidate, projectMainFile } from "~/lib/projects/main-file";
import type { SettingEntry } from "~/lib/settings/settings-catalog";
import {
  autoCompileDelays,
  editorFontSizes,
  editorLintDelays,
  type Settings,
} from "~/lib/settings/settings.schema";
import type { ProjectContextValue } from "~/providers/project-provider";
import { useTheme } from "~/providers/theme-provider";

import styles from "./settings-workspace.module.css";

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

export type Account = {
  settings: () => Settings;
  save: (update: (current: Settings) => Settings) => void;
};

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
      <SelectTrigger class="w-48 max-w-full justify-between">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectList />
      </SelectContent>
    </Select>
  );
}

function number({ get, set }: Binding<number>, min: number, max: number) {
  const [draft, setDraft] = createSignal<number | null>();
  const commit = (next: number | null) => {
    setDraft(undefined);
    if (next !== null && next !== get()) set(next);
  };
  return (
    <NumberField
      class="w-36"
      value={draft() === undefined ? get() : draft()}
      min={min}
      max={max}
      step={1}
      onValueChange={(next, details) => {
        if (details.source === "agent") commit(next);
        else setDraft(next);
      }}
      onValueCommit={commit}
    />
  );
}

function toggle({ get, set }: Binding<boolean>) {
  return (
    <Switch checked={get()} onCheckedChange={set}>
      <SwitchThumb />
    </Switch>
  );
}

function SettingControl(props: { children: JSX.Element }) {
  return (
    <div class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end">
      {props.children}
    </div>
  );
}

function selectControl<T extends string | number>(
  binding: Binding<T>,
  options: Option<T>[],
) {
  return <SettingControl>{select(binding, options)}</SettingControl>;
}

export function SettingRow(props: {
  project?: ProjectContextValue;
  entry: SettingEntry;
  account: Account;
  appearance: AppearanceControls;
  onError: (message: string) => void;
}) {
  const project = props.project;
  const { store } = useTheme();
  const { id, scope } = props.entry;
  const shared = scope === "project";
  const disabled = () => shared && !project?.state.canWrite;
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
      ?.editConfig(id.split("."), value)
      .catch((error: unknown) =>
        props.onError(
          error instanceof Error
            ? error.message
            : "Could not change texfolia.toml.",
        ),
      );
  }

  const config = () => project?.toolchain;
  const grammar = () => config()?.spelling?.grammar;
  const language = () => config()?.spelling?.language;
  const spelling = () => settings().spelling;

  function userControl() {
    switch (id) {
      case "appearance.scheme":
        return <ColorSchemeControl controls={props.appearance} />;
      case "appearance.light":
        return <ThemeControl controls={props.appearance} mode="light" />;
      case "appearance.dark":
        return <ThemeControl controls={props.appearance} mode="dark" />;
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
    if (!project) return null;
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
        return selectControl(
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
        <SettingControl>
          {render({ get: () => value() ?? defaultValue(), set: write })}
        </SettingControl>
        <div class="text-muted-foreground flex flex-wrap items-center gap-2 text-sm @lg:col-span-full">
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

  return (
    <Field
      disabled={disabled()}
      class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
    >
      <FieldLabel class="font-medium @lg:col-start-1 @lg:row-start-1">
        {props.entry.title}
      </FieldLabel>
      <FieldDescription class="text-muted-foreground @lg:col-start-1 @lg:row-start-2">
        {props.entry.description}
      </FieldDescription>
      {shared ? (
        projectControl()
      ) : (
        <SettingControl>
          <div
            class={styles.control}
            inert={!store()}
            aria-busy={store() ? "false" : "true"}
          >
            {userControl()}
          </div>
        </SettingControl>
      )}
      <Show when={!shared && override()}>
        {(value) => (
          <p class="text-muted-foreground text-sm @lg:col-span-full">
            This project's texfolia.toml sets {value()}, which takes precedence
            here.
          </p>
        )}
      </Show>
    </Field>
  );
}
