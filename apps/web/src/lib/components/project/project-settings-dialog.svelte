<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    CodeXml,
    FolderCog,
    Palette,
    Play,
    SpellCheck,
  } from "@lucide/svelte";

  import AppearanceSettings from "#lib/components/settings/appearance-settings.svelte";
  import PreferencesSettings from "#lib/components/settings/preferences-settings.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";
  import type { Settings } from "#lib/settings/settings.schema.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
    settings: Settings;
    onSettingsChange: (next: Settings) => void;
  }

  let { workspace, settings, onSettingsChange }: Props = $props();

  let activeSection = $state<string | null>("editor");
  let projectNameDraft = $state("");
  let mainFileDraft = $state<string | null>("");
  let engineDraft = $state<string | null>("pdflatex");
  let projectSaving = $state(false);
  let projectSaved = $state(false);
  let projectError = $state("");

  $effect(() => {
    projectNameDraft = workspace.projectName;
    mainFileDraft = workspace.mainFile;
    engineDraft = workspace.engine;
  });

  const texFileOptions = $derived(
    workspace.nodes
      .filter((n) => n.kind === "text" && n.path.endsWith(".tex"))
      .map((f) => ({ value: f.path, label: f.path })),
  );

  const engineOptions = [
    { value: "pdflatex", label: "pdfLaTeX" },
    { value: "xelatex", label: "XeLaTeX" },
    { value: "lualatex", label: "LuaLaTeX" },
  ] as const;

  const tabs = [
    { value: "project", label: "Project", icon: FolderCog },
    { value: "editor", label: "Editor", icon: CodeXml },
    { value: "appearance", label: "Appearance", icon: Palette },
    { value: "compile", label: "Compile", icon: Play },
    { value: "spelling", label: "Spelling", icon: SpellCheck },
  ] as const;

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
</script>

<Dialog.Root
  open={workspace.settingsDialogOpen}
  onOpenChange={(open) => {
    workspace.settingsDialogOpen = open;
    if (!open) projectSaved = false;
  }}
>
  <Dialog.Backdrop />
  <Dialog.Content width="56rem">
    <Dialog.Header>
      <Dialog.Title>Settings</Dialog.Title>
      <Dialog.Description>
        Configure project, editor, appearance, compile, and spelling settings.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Body>
      <Tabs.Root bind:value={activeSection}>
        <Tabs.List variant="underline">
          {#each tabs as tab (tab.value)}
            {const Icon = $derived(tab.icon)}
            <Tabs.Tab value={tab.value}>
              <Icon size={14} aria-hidden="true" />
              <span>{tab.label}</span>
            </Tabs.Tab>
          {/each}
        </Tabs.List>

        <Tabs.Panel value="project" style="padding-top: 1rem">
          <form
            method="POST"
            action="?/updateConfig"
            onsubmit={saveProjectSettings}
            class={styles.stack}
            style="gap: 1rem; max-width: 32rem"
          >
            <Field.Root>
              <Field.Label>Project name</Field.Label>
              <Input
                name="name"
                bind:value={projectNameDraft}
                disabled={!workspace.canWrite}
              />
              <Field.Description>
                Display name shown in the workspace and project list.
              </Field.Description>
            </Field.Root>

            <Field.Root>
              <Field.Label>Main document</Field.Label>
              <input
                type="hidden"
                name="mainFile"
                value={mainFileDraft ?? ""}
              />
              <Select.Root
                bind:value={mainFileDraft}
                disabled={!workspace.canWrite}
              >
                <Select.Trigger aria-label="Main document">
                  <Select.Value placeholder="Select main file" />
                </Select.Trigger>
                <Select.Content>
                  {#each texFileOptions as opt (opt.value)}
                    <Select.Item value={opt.value}>{opt.label}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
              <Field.Description>
                The entry file Texfolia compiles.
              </Field.Description>
            </Field.Root>

            <Field.Root>
              <Field.Label>Engine</Field.Label>
              <input
                type="hidden"
                name="engine"
                value={engineDraft ?? "pdflatex"}
              />
              <Select.Root
                bind:value={engineDraft}
                disabled={!workspace.canWrite}
              >
                <Select.Trigger aria-label="Engine">
                  <Select.Value placeholder="Select engine" />
                </Select.Trigger>
                <Select.Content>
                  {#each engineOptions as opt (opt.value)}
                    <Select.Item value={opt.value}>{opt.label}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
              <Field.Description>
                The TeX Live engine used to build your PDF.
              </Field.Description>
            </Field.Root>

            {#if projectSaved}
              <Alert.Root variant="success">
                <Alert.Description>Project settings saved.</Alert.Description>
              </Alert.Root>
            {/if}
            {#if projectError}
              <Alert.Root variant="error">
                <Alert.Description>{projectError}</Alert.Description>
              </Alert.Root>
            {/if}

            {#if workspace.canWrite}
              <div style="display: flex; align-items: center; gap: 0.75rem">
                <Button type="submit" size="sm" loading={projectSaving}>
                  Save project settings
                </Button>
                <Button href="/settings/account" variant="link" size="sm">
                  All account settings →
                </Button>
              </div>
            {/if}
          </form>
        </Tabs.Panel>

        <Tabs.Panel value="editor" style="padding-top: 1rem">
          <PreferencesSettings
            section="editor"
            initialSettings={settings}
            {onSettingsChange}
          />
        </Tabs.Panel>

        <Tabs.Panel value="appearance" style="padding-top: 1rem">
          <AppearanceSettings editor={settings.editor} />
        </Tabs.Panel>

        <Tabs.Panel value="compile" style="padding-top: 1rem">
          <PreferencesSettings
            section="compile"
            initialSettings={settings}
            {onSettingsChange}
          />
        </Tabs.Panel>

        <Tabs.Panel value="spelling" style="padding-top: 1rem">
          <PreferencesSettings
            section="spelling"
            initialSettings={settings}
            {onSettingsChange}
          />
        </Tabs.Panel>
      </Tabs.Root>
    </Dialog.Body>
  </Dialog.Content>
</Dialog.Root>
