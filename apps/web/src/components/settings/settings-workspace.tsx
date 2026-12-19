import { Search, X } from "@lucide/solid";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input, InputClear, InputGroup } from "@ui-sdk/solid/input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { createMemo, createSignal, For, Show } from "solid-js";

import {
  AppearancePreviews,
  useAppearanceControls,
  type AppearanceControls,
} from "~/components/settings/appearance-page";
import {
  searchSettings,
  type SettingScope,
} from "~/lib/settings/settings-catalog";
import type { Settings } from "~/lib/settings/settings.schema";
import type { ProjectContextValue } from "~/providers/project-provider";
import { useTheme } from "~/providers/theme-provider";

import { SettingRow, type Account } from "./setting-row";

export function SettingsWorkspace(props: {
  project?: ProjectContextValue;
  pageSection?: string;
}) {
  const project = props.project;
  const [query, setQuery] = createSignal("");
  const [error, setError] = createSignal("");

  const { store } = useTheme();
  const appearance = useAppearanceControls(store);
  const account = {
    settings: appearance.settings,
    save(update: (current: Settings) => Settings) {
      const current = store();
      if (!current) return;
      setError("");
      void current
        .save(update(current.get()))
        .catch(() =>
          setError("Could not save your settings. Check your connection."),
        );
    },
  };
  const content = (scope: SettingScope) => (
    <div class="@container flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <Show when={error() || appearance.error()}>
        <p
          role="alert"
          class="border-border text-destructive border-b px-4 py-2 text-sm"
        >
          {error() || appearance.error()}
        </p>
      </Show>
      <ScopeSettings
        project={project}
        pageSection={props.pageSection}
        scope={scope}
        query={query()}
        onQuery={setQuery}
        account={account}
        appearance={appearance}
        onError={setError}
      />
    </div>
  );
  if (!project) return content("user");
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
      <For each={["user", "project"] as const}>
        {(scope) => (
          <TabsPanel
            value={scope}
            class="@container flex min-h-0 min-w-0 flex-1 p-0"
          >
            {content(scope)}
          </TabsPanel>
        )}
      </For>
    </Tabs>
  );
}

const descriptions: Record<string, string> = {
  appearance: "Choose the colors you see in the app and editor.",
  editor: "Customize how you write and navigate your documents.",
  compile: "Choose how your documents build and update.",
  spelling: "Choose a dictionary and configure grammar checks.",
  formatting: "Set formatting rules for this project.",
  linting: "Choose which issues the editor reports for this project.",
};

function ScopeSettings(props: {
  project?: ProjectContextValue;
  pageSection?: string;
  scope: SettingScope;
  account: Account;
  appearance: AppearanceControls;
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

  const sectionContent = (
    result: () => ReturnType<typeof searchSettings>[number],
  ) => (
    <div class="@container mx-auto w-full max-w-[52rem] px-5 py-6 text-sm @2xl:px-10 @2xl:py-16">
      <h2 class="text-2xl font-medium tracking-tight">
        {result().section.title}
      </h2>
      <p class="text-muted-foreground mt-1.5 mb-9 text-sm">
        {descriptions[result().section.id]}
      </p>
      <Show when={result().section.id === "appearance"}>
        <h3 class="mb-3 text-sm font-medium">Visual style</h3>
      </Show>
      <div class="border-divider divide-divider grid divide-y border-t">
        <For each={result().entries} keyed={(entry) => entry.id}>
          {(entry) => (
            <div class="py-3.5">
              <SettingRow
                project={props.project}
                entry={entry()}
                account={props.account}
                appearance={props.appearance}
                onError={props.onError}
              />
            </div>
          )}
        </For>
      </div>
      <Show when={result().section.id === "appearance" && !props.query}>
        <AppearancePreviews controls={props.appearance} />
      </Show>
    </div>
  );
  if (props.pageSection)
    return (
      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show
          when={results().find(
            ({ section }) => section.id === props.pageSection,
          )}
        >
          {sectionContent}
        </Show>
      </div>
    );
  return (
    <Tabs
      orientation="vertical"
      value={selected()}
      onValueChange={(value) => setChosen(value)}
      class="flex min-h-0 min-w-0 flex-1 flex-col @2xl:flex-row"
    >
      <aside class="flex max-h-[40%] min-w-0 shrink-0 flex-col gap-3 overflow-x-hidden overflow-y-auto p-3 @2xl:max-h-none @2xl:w-56 @2xl:pt-6">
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
          class="flex-col gap-1 overflow-x-hidden border-0"
        >
          <For each={results()} keyed={(result) => result.section.id}>
            {(result) => (
              <TabsTab
                value={result().section.id}
                class="min-h-8 w-full shrink-0 justify-between gap-2 rounded-md border-0 px-2 py-1 text-start text-sm font-normal whitespace-normal hover:bg-(--hover) data-selected:bg-(--pressed) data-selected:font-medium"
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
            class="@container min-h-0 min-w-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto p-0"
          >
            {sectionContent(result)}{" "}
          </TabsPanel>
        )}
      </For>
    </Tabs>
  );
}
