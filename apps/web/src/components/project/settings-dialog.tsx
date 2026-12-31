import {
  FolderCogIcon,
  PaintBoardIcon,
  PlayIcon,
  SourceCodeIcon,
  SpellCheckIcon,
} from "@hugeicons/core-free-icons";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";

import { Message } from "#components/message.tsx";
import { OptionSelect, optionsOf } from "#components/option-select.tsx";
import { AppearanceSettings } from "#components/settings/appearance-settings.tsx";
import { PreferencesSettings } from "#components/settings/preferences-settings.tsx";
import { PreferencesPage } from "#components/settings/settings-ui.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { Input } from "#components/ui/input.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "#components/ui/tabs.tsx";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { changeProjectConfig } from "#lib/projects/workspace.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

const tabs = [
  { value: "project", label: "Project", icon: FolderCogIcon },
  { value: "editor", label: "Editor", icon: SourceCodeIcon },
  { value: "appearance", label: "Appearance", icon: PaintBoardIcon },
  { value: "compile", label: "Compile", icon: PlayIcon },
  { value: "spelling", label: "Spelling", icon: SpellCheckIcon },
] as const;

const engineOptions = optionsOf({
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  lualatex: "LuaLaTeX",
});

export function ProjectSettingsDialog() {
  const workspace = useWorkspace();
  const open = useWorkspaceState((state) => state.settingsDialogOpen);
  const compact = useWorkspaceState((state) => state.compact);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => workspace.update({ settingsDialogOpen: next })}
    >
      <DialogContent className="bg-sidebar h-160 max-w-[60rem]">
        <Tabs
          defaultValue="editor"
          orientation={compact ? "horizontal" : "vertical"}
          className="min-h-0 flex-1 gap-0"
        >
          <div className="flex shrink-0 flex-col gap-2 p-2 md:w-52">
            <DialogTitle className="px-2 pt-2 pb-1 text-base">
              Settings
            </DialogTitle>
            <DialogDescription className="sr-only">
              Project, editor, appearance, compile and spelling settings.
            </DialogDescription>
            <TabsList className="w-full justify-start gap-0.5 overflow-x-auto bg-transparent p-0">
              {tabs.map(({ value, label, icon }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="text-sidebar-foreground hover:bg-sidebar-accent aria-selected:bg-sidebar-accent grow-0 justify-start gap-2 px-2 font-normal aria-selected:font-medium sm:h-8"
                >
                  <Icon icon={icon} />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <div className="bg-background m-2 min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-none rounded-lg border p-6 max-md:mt-0 md:ms-0">
            <TabsContent value="project">
              <ProjectSettings />
            </TabsContent>
            <TabsContent value="appearance">
              <AppearanceSettings />
            </TabsContent>
            {(["editor", "compile", "spelling"] as const).map((section) => (
              <TabsContent key={section} value={section}>
                <PreferencesSettings section={section} />
              </TabsContent>
            ))}
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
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
    <PreferencesPage title="Project">
      <form onSubmit={submit} className="flex max-w-lg flex-col gap-4">
        <Field>
          <FieldLabel>Project name</FieldLabel>
          <Input name="name" defaultValue={projectName} disabled={!canManage} />
        </Field>

        <Field>
          <FieldLabel>Main document</FieldLabel>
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
        </Field>

        <Field>
          <FieldLabel>Engine</FieldLabel>
          <OptionSelect
            aria-label="Engine"
            options={engineOptions}
            value={engine}
            onValueChange={setEngine}
            disabled={!canWrite}
          />
        </Field>

        {canWrite && (
          <div className="flex flex-wrap items-start gap-x-3">
            <Button type="submit" loading={save.isPending}>
              Save
            </Button>
            <Button variant="link" render={<Link to="/settings/account" />}>
              Account settings
            </Button>
            <Message variant="success" className="basis-40">
              {save.isSuccess && "Saved."}
            </Message>
            <Message variant="error" className="basis-40">
              {save.isError &&
                requestErrorMessage(
                  save.error,
                  "Could not save project settings.",
                )}
            </Message>
          </div>
        )}
      </form>
    </PreferencesPage>
  );
}
