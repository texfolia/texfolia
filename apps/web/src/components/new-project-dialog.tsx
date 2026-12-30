import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { GitBranch } from "lucide-react";
import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  useState,
} from "react";

import { Message } from "#components/message.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import {} from "#components/ui/dialog.tsx";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field.tsx";
import { Input } from "#components/ui/input.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "#components/ui/segmented-control.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select.tsx";
import {
  createProject,
  importFiles,
  importGit,
  projectsKey,
  templatesQuery,
} from "#lib/projects/projects.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

const modes = {
  template: {
    label: "Template",
    submit: "Create project",
    create: (form: FormData) =>
      createProject({
        data: {
          name: textOf(form, "name"),
          template: textOf(form, "template"),
        },
      }),
  },
  upload: {
    label: "Upload",
    submit: "Create project",
    create: (form: FormData) => importFiles({ data: form }),
  },
  git: {
    label: "Import Git",
    submit: "Import project",
    create: (form: FormData) =>
      importGit({
        data: { name: textOf(form, "name"), url: textOf(form, "url") },
      }),
  },
};

type Mode = keyof typeof modes;

const textOf = (form: FormData, name: string) => String(form.get(name) ?? "");

export function NewProjectDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[30rem]">
        <DialogHeader>
          <div className="flex flex-col gap-1">
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              Start from a LaTeX template, upload files or a ZIP archive, or
              clone a Git repository.
            </DialogDescription>
          </div>
        </DialogHeader>
        <NewProjectForm onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function NewProjectForm({ onCancel }: { onCancel: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("template");
  const create = useMutation({
    mutationFn: (form: FormData) => modes[mode].create(form),
    onSuccess: async (projectId) => {
      await navigate({ to: "/project/$projectId", params: { projectId } });
      await queryClient.invalidateQueries({ queryKey: projectsKey });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate(new FormData(event.currentTarget));
  }

  return (
    <div className="flex flex-col gap-3.5">
      <SegmentedControl
        aria-label="Creation mode"
        value={mode}
        onValueChange={(next) => {
          setMode(next as Mode);
          create.reset();
        }}
      >
        <SegmentedControlItem value="template">Template</SegmentedControlItem>
        <SegmentedControlItem value="upload">Upload</SegmentedControlItem>
        <SegmentedControlItem value="git">
          <GitBranch aria-hidden="true" />
          <span>Import Git</span>
        </SegmentedControlItem>
      </SegmentedControl>

      <form onSubmit={submit} className="flex flex-col gap-3.5">
        {mode === "upload" && (
          <LabeledField label="Files">
            <input
              name="files"
              type="file"
              multiple
              required
              aria-label="Files"
              onChange={nameAfterArchive}
              className="border-input bg-background w-full rounded-lg border px-2.5 py-1.5 text-[0.8125rem]"
            />
            <FieldDescription>
              A single ZIP archive is unpacked with its folders.
            </FieldDescription>
          </LabeledField>
        )}
        <LabeledField label="Project name">
          <Input name="name" required maxLength={160} placeholder="My Paper" />
        </LabeledField>
        {mode === "template" && <TemplateField />}
        {mode === "git" && (
          <LabeledField label="Repository URL">
            <Input
              name="url"
              type="url"
              required
              placeholder="https://github.com/org/repo.git"
            />
          </LabeledField>
        )}
        <div className="flex items-start justify-end gap-2 pt-1">
          <Message variant="error">
            {create.isError &&
              requestErrorMessage(
                create.error,
                "The project could not be created. Try again.",
              )}
          </Message>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending}>
            {modes[mode].submit}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Suggests an archive's name for a project that has none yet. */
function nameAfterArchive({
  currentTarget: { files, form },
}: ChangeEvent<HTMLInputElement>) {
  const name = form?.elements.namedItem("name");
  const [file] = files ?? [];
  if (
    name instanceof HTMLInputElement &&
    !name.value &&
    files?.length === 1 &&
    file?.name.toLowerCase().endsWith(".zip")
  )
    name.value = file.name.slice(0, -4);
}

function TemplateField() {
  const templates = useSuspenseQuery(templatesQuery).data;
  return (
    <LabeledField label="Template">
      <Select
        name="template"
        items={templates}
        defaultValue={templates[0]?.value}
      >
        <SelectTrigger aria-label="Template">
          <SelectValue placeholder="Choose template" />
        </SelectTrigger>
        <SelectContent>
          {templates.map(({ value, label }) => (
            <SelectItem key={value} value={value} label={label}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </LabeledField>
  );
}

function LabeledField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      {children}
    </Field>
  );
}
