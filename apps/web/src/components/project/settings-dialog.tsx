import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CodeXml, FolderCog, Palette, Play, SpellCheck } from "lucide-react";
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
  const compact = useWorkspaceState((state) => state.compact);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => workspace.update({ settingsDialogOpen: next })}
    >
      <DialogContent className="bg-sidebar h-160 gap-0 p-0 sm:max-w-[60rem]">
        <Tabs
          defaultValue="editor"
          orientation={compact ? "horizontal" : "vertical"}
          className="min-h-0 flex-1 gap-0"
        >
          <div className="flex shrink-0 flex-col gap-2 p-2 md:w-52">
            <DialogTitle className="px-2 pt-2 pb-1">Settings</DialogTitle>
            <DialogDescription className="sr-only">
              Project, editor, appearance, compile and spelling settings.
            </DialogDescription>
            <TabsList className="w-full justify-start gap-0.5 overflow-x-auto bg-transparent p-0">
              {tabs.map(({ value, label, Icon }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="text-sidebar-foreground hover:bg-sidebar-accent aria-selected:bg-sidebar-accent h-8 flex-none justify-start gap-2 border-0 px-2 font-normal shadow-none! aria-selected:font-medium"
                >
                  <Icon aria-hidden="true" />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <div className="bg-background m-2 min-h-0 min-w-0 flex-1 overflow-y-auto rounded-lg border p-6 max-md:mt-0 md:ms-0">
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
