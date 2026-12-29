import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CodeXml, FolderCog, Palette, Play, SpellCheck } from "lucide-react";
import { type FormEvent, useState } from "react";

import { AppearanceSettings } from "#lib/components/settings/appearance-settings.tsx";
import { PreferencesSettings } from "#lib/components/settings/preferences-settings.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Dialog from "#lib/components/ui/dialog.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { OptionSelect, optionsOf } from "#lib/components/ui/option-select.tsx";
import * as Tabs from "#lib/components/ui/tabs.tsx";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { changeProjectConfig } from "#lib/projects/workspace.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

const tabs = [
  { value: "project", label: "Project", Icon: FolderCog },
  { value: "editor", label: "Editor", Icon: CodeXml },
  { value: "appearance", label: "Appearance", Icon: Palette },
  { value: "compile", label: "Compile", Icon: Play },
  { value: "spelling", label: "Spelling", Icon: SpellCheck },
] as const;

const engineOptions = optionsOf({
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  lualatex: "LuaLaTeX",
});

export function ProjectSettingsDialog() {
  const workspace = useWorkspace();
  const open = useWorkspaceState((state) => state.settingsDialogOpen);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => workspace.update({ settingsDialogOpen: next })}
    >
      <Dialog.Backdrop />
      <Dialog.Content width="56rem">
        <Dialog.Header>
          <Dialog.Title>Settings</Dialog.Title>
          <Dialog.Description>
            Configure project, editor, appearance, compile, and spelling
            settings.
          </Dialog.Description>
        </Dialog.Header>
        <Dialog.Body>
          <Tabs.Root defaultValue="editor">
            <Tabs.List variant="underline">
              {tabs.map(({ value, label, Icon }) => (
                <Tabs.Tab key={value} value={value}>
                  <Icon size={14} aria-hidden="true" />
                  <span>{label}</span>
                </Tabs.Tab>
              ))}
            </Tabs.List>
            <Tabs.Panel value="project" className="pt-4">
              <ProjectSettings />
            </Tabs.Panel>
            <Tabs.Panel value="appearance" className="pt-4">
              <AppearanceSettings />
            </Tabs.Panel>
            {(["editor", "compile", "spelling"] as const).map((section) => (
              <Tabs.Panel key={section} value={section} className="pt-4">
                <PreferencesSettings section={section} />
              </Tabs.Panel>
            ))}
          </Tabs.Root>
        </Dialog.Body>
      </Dialog.Content>
    </Dialog.Root>
  );
}

function ProjectSettings() {
  const workspace = useWorkspace();
  const project = useProject();
  const { projectName, canManage, canWrite, nodes } = project;
  const [mainFile, setMainFile] = useState(project.mainFile);
  const [engine, setEngine] = useState(project.engine);
  const save = useMutation({
    mutationFn: async (name: string) => {
      await changeProjectConfig({
        data: {
          projectId: workspace.projectId,
          patch: {
            name: canManage && name !== projectName ? name : undefined,
            mainFile,
            engine,
          },
        },
      });
      await workspace.refresh();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A field that cannot be changed is not part of the form.
    const name = new FormData(event.currentTarget).get("name");
    save.mutate(typeof name === "string" ? name : projectName);
  }

  return (
    <form onSubmit={submit} className="flex max-w-lg flex-col gap-4">
      <Field.Root>
        <Field.Label>Project name</Field.Label>
        <Input name="name" defaultValue={projectName} disabled={!canManage} />
        <Field.Description>
          Display name shown in the workspace and project list.
        </Field.Description>
      </Field.Root>

      <Field.Root>
        <Field.Label>Main document</Field.Label>
        <OptionSelect
          aria-label="Main document"
          options={nodes
            .filter(
              ({ kind, path }) => kind === "text" && path.endsWith(".tex"),
            )
            .map(({ path }) => ({ value: path, label: path }))}
          value={mainFile}
          onValueChange={setMainFile}
          placeholder="Select main file"
          disabled={!canWrite}
        />
        <Field.Description>The entry file Texfolia compiles.</Field.Description>
      </Field.Root>

      <Field.Root>
        <Field.Label>Engine</Field.Label>
        <OptionSelect
          aria-label="Engine"
          options={engineOptions}
          value={engine}
          onValueChange={setEngine}
          disabled={!canWrite}
        />
        <Field.Description>
          The TeX Live engine used to build your PDF.
        </Field.Description>
      </Field.Root>

      {canWrite && (
        <div className="flex flex-wrap items-start gap-x-3">
          <Button type="submit" size="sm" loading={save.isPending}>
            Save project settings
          </Button>
          <Button
            variant="link"
            size="sm"
            render={<Link to="/settings/account" />}
          >
            All account settings →
          </Button>
          <Alert.Message variant="success" className="basis-40">
            {save.isSuccess && "Project settings saved."}
          </Alert.Message>
          <Alert.Message variant="error" className="basis-40">
            {save.isError &&
              requestErrorMessage(
                save.error,
                "Could not save project settings.",
              )}
          </Alert.Message>
        </div>
      )}
    </form>
  );
}
