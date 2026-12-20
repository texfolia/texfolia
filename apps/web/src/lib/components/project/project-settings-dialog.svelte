<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    CodeXml,
    FolderCog,
    Palette,
    Play,
    SpellCheck,
    X,
  } from "@lucide/svelte";
  import {
    Dialog,
    DialogBackdrop,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
  } from "@ui-sdk/svelte/dialog";
  import { Field, FieldDescription, FieldLabel } from "@ui-sdk/svelte/field";
  import { Separator } from "@ui-sdk/svelte/separator";
  import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/svelte/tabs";

  import AppearanceSettings from "#lib/components/settings/appearance-settings.svelte";
  import PreferencesSettings from "#lib/components/settings/preferences-settings.svelte";
  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";
  import type { Settings } from "#lib/settings/settings.schema.ts";

  let {
    workspace,
    settings,
    onSettingsChange,
  }: {
    workspace: ProjectWorkspaceState;
    settings: Settings;
    onSettingsChange: (next: Settings) => void;
  } = $props();

  type SectionId = "project" | "editor" | "appearance" | "compile" | "spelling";

  let activeSection = $state<SectionId>("editor");
  let projectSaving = $state(false);
  let projectSaved = $state(false);
  let projectError = $state("");

  async function saveProjectSettings(event: SubmitEvent) {
    event.preventDefault();
    if (projectSaving) return;
    const form = event.currentTarget as HTMLFormElement;
    projectSaving = true;
    projectSaved = false;
    projectError = "";
    try {
      const res = await fetch("?/updateConfig", {
        method: "POST",
        body: new FormData(form),
      });
      if (res.ok) {
        await invalidateAll();
        projectSaved = true;
      } else {
        projectError = "Could not save project settings.";
      }
    } catch {
      projectError = "Could not save project settings.";
    } finally {
      projectSaving = false;
    }
  }

  const texFiles = $derived(
    workspace.nodes.filter((n) => n.kind === "text" && n.path.endsWith(".tex")),
  );

  const navItems: readonly {
    id: SectionId;
    label: string;
    group: "Project" | "App";
    icon: typeof CodeXml;
  }[] = [
    { id: "project", label: "Project", group: "Project", icon: FolderCog },
    { id: "editor", label: "Editor", group: "App", icon: CodeXml },
    { id: "appearance", label: "Appearance", group: "App", icon: Palette },
    { id: "compile", label: "Compile", group: "App", icon: Play },
    {
      id: "spelling",
      label: "Spelling and grammar",
      group: "App",
      icon: SpellCheck,
    },
  ];
</script>

<Dialog
  open={workspace.settingsDialogOpen}
  onOpenChange={(open) => {
    workspace.settingsDialogOpen = open;
    if (!open) projectSaved = false;
  }}
>
  <DialogBackdrop class="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" />
  <DialogContent
    class="border-border bg-background text-foreground fixed inset-0 z-50 m-auto flex h-[min(46rem,calc(100dvh-2rem))] w-[min(64rem,calc(100vw-2rem))] max-w-none flex-col overflow-hidden rounded-xl border p-0 shadow-2xl"
  >
    <div
      class="border-border bg-chrome flex h-12 shrink-0 items-center justify-between border-b px-4"
    >
      <div class="min-w-0">
        <DialogTitle class="text-sm font-semibold">Settings</DialogTitle>
        <DialogDescription class="sr-only">
          Configure editor, appearance, compile, spelling, and project settings
          for {workspace.projectName}.
        </DialogDescription>
      </div>
      <DialogClose
        aria-label="Close settings dialog"
        class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-7 place-items-center rounded-md"
      >
        <X class="size-4" aria-hidden="true" />
      </DialogClose>
    </div>

    <Tabs
      orientation="vertical"
      value={activeSection}
      onValueChange={(value) => {
        if (
          value === "project" ||
          value === "editor" ||
          value === "appearance" ||
          value === "compile" ||
          value === "spelling"
        ) {
          activeSection = value;
        }
      }}
      class="flex min-h-0 flex-1 flex-col md:flex-row"
    >
      <aside
        class="border-border bg-chrome flex shrink-0 flex-col justify-between border-b p-2.5 md:w-56 md:border-e md:border-b-0"
      >
        <TabsList
          aria-label="Settings sections"
          class="flex flex-row gap-1 overflow-x-auto border-0 p-0 md:flex-col"
        >
          {#each navItems as item, idx (item.id)}
            {#if idx === 0 || navItems[idx - 1]?.group !== item.group}
              <div
                class="text-muted-foreground hidden px-2 pt-2 pb-1 text-[11px] font-medium first:pt-1 md:block"
              >
                {item.group}
              </div>
            {/if}
            <TabsTab
              value={item.id}
              class="flex h-8 shrink-0 items-center gap-2 rounded-md border-0 px-2 text-start text-xs font-normal whitespace-nowrap hover:bg-(--hover) data-selected:bg-(--pressed) data-selected:font-medium md:w-full"
            >
              <item.icon
                class="size-3.5 shrink-0 opacity-75"
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </TabsTab>
          {/each}
        </TabsList>

        <div class="hidden pt-2 md:block">
          <Separator decorative class="mb-2" />
          <a
            href="/settings/account"
            class="text-muted-foreground hover:text-foreground block rounded-md px-2 py-1.5 text-xs transition-colors"
          >
            All account settings →
          </a>
        </div>
      </aside>

      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-10 md:py-10">
        <TabsPanel value="project" class="p-0">
          <div class="@container mx-auto w-full max-w-[52rem] text-sm">
            <h1 class="text-2xl font-medium tracking-tight">Project</h1>
            <p class="text-muted-foreground mt-1.5 mb-9 text-sm">
              Configure compiler and document settings for {workspace.projectName}.
            </p>

            <form
              method="POST"
              action="?/updateConfig"
              onsubmit={saveProjectSettings}
            >
              <div class="border-divider divide-divider grid divide-y border-t">
                <div class="py-3.5">
                  <Field
                    class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
                  >
                    <FieldLabel
                      class="font-medium @lg:col-start-1 @lg:row-start-1"
                    >
                      Project name
                    </FieldLabel>
                    <FieldDescription
                      class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
                    >
                      Display name shown in the workspace and project list.
                    </FieldDescription>
                    <div
                      class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
                    >
                      <input
                        id="proj-dialog-name"
                        name="name"
                        type="text"
                        value={workspace.projectName}
                        disabled={!workspace.canWrite}
                        oninput={() => {
                          projectSaved = false;
                        }}
                        class="border-border bg-background h-8 w-full rounded-md border px-2.5 text-xs"
                      />
                    </div>
                  </Field>
                </div>

                <div class="py-3.5">
                  <Field
                    class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
                  >
                    <FieldLabel
                      class="font-medium @lg:col-start-1 @lg:row-start-1"
                    >
                      Main document
                    </FieldLabel>
                    <FieldDescription
                      class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
                    >
                      The file Texfolia compiles as the entry point.
                    </FieldDescription>
                    <div
                      class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
                    >
                      <select
                        id="proj-dialog-main"
                        name="mainFile"
                        aria-label="Main document"
                        value={workspace.mainFile}
                        disabled={!workspace.canWrite}
                        onchange={() => {
                          projectSaved = false;
                        }}
                        class="border-border bg-background h-8 w-48 max-w-full rounded-md border px-2 text-xs"
                      >
                        {#each texFiles as f (f.id)}
                          <option value={f.path}>{f.path}</option>
                        {/each}
                      </select>
                    </div>
                  </Field>
                </div>

                <div class="py-3.5">
                  <Field
                    class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
                  >
                    <FieldLabel
                      class="font-medium @lg:col-start-1 @lg:row-start-1"
                    >
                      Engine
                    </FieldLabel>
                    <FieldDescription
                      class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
                    >
                      The TeX Live engine that builds the PDF.
                    </FieldDescription>
                    <div
                      class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
                    >
                      <select
                        id="proj-dialog-engine"
                        name="engine"
                        aria-label="Engine"
                        value={workspace.engine}
                        disabled={!workspace.canWrite}
                        onchange={() => {
                          projectSaved = false;
                        }}
                        class="border-border bg-background h-8 w-48 max-w-full rounded-md border px-2 text-xs"
                      >
                        <option value="pdflatex">pdfLaTeX</option>
                        <option value="xelatex">XeLaTeX</option>
                        <option value="lualatex">LuaLaTeX</option>
                      </select>
                    </div>
                  </Field>
                </div>
              </div>

              {#if workspace.canWrite}
                <div class="mt-5 flex items-center gap-3">
                  <Button type="submit" size="sm" disabled={projectSaving}>
                    {projectSaving ? "Saving…" : "Save project settings"}
                  </Button>
                  {#if projectSaved}
                    <p class="text-muted-foreground text-xs" role="status">
                      Project settings saved.
                    </p>
                  {/if}
                  {#if projectError}
                    <p class="text-destructive text-xs" role="alert">
                      {projectError}
                    </p>
                  {/if}
                </div>
              {/if}
            </form>
          </div>
        </TabsPanel>

        <TabsPanel value="editor" class="p-0">
          <PreferencesSettings
            section="editor"
            initialSettings={settings}
            {onSettingsChange}
          />
        </TabsPanel>

        <TabsPanel value="appearance" class="p-0">
          <AppearanceSettings editor={settings.editor} />
        </TabsPanel>

        <TabsPanel value="compile" class="p-0">
          <PreferencesSettings
            section="compile"
            initialSettings={settings}
            {onSettingsChange}
          />
        </TabsPanel>

        <TabsPanel value="spelling" class="p-0">
          <PreferencesSettings
            section="spelling"
            initialSettings={settings}
            {onSettingsChange}
          />
        </TabsPanel>
      </div>
    </Tabs>
  </DialogContent>
</Dialog>
