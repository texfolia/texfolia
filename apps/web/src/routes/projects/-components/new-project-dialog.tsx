import {
  IconArrowLeft,
  IconBrandGit,
  IconFileText,
  IconFolderPlus,
  IconTemplate,
} from "@tabler/icons-react";
import { Button } from "@texfolia/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@texfolia/ui/components/dialog";
import { useState } from "react";

import { FilesProjectForm } from "./files-project-form";
import { GitImport } from "./git-import";
import { ProjectForm } from "./project-form";
import { TemplateProjectForm } from "./template-project-form";

type Source = "blank" | "template" | "git" | "files";
const sources = [
  {
    id: "blank",
    title: "Blank",
    description: "An empty main.tex, ready for your ideas.",
    icon: IconFileText,
  },
  {
    id: "template",
    title: "Template",
    description: "Start from an article, thesis, or slides.",
    icon: IconTemplate,
  },
  {
    id: "git",
    title: "Git repository",
    description: "Import from GitHub or GitLab, with history.",
    icon: IconBrandGit,
  },
  {
    id: "files",
    title: "Files or folder",
    description: "Upload the sources you already have.",
    icon: IconFolderPlus,
  },
] satisfies {
  id: Source;
  title: string;
  description: string;
  icon: typeof IconFileText;
}[];

export function NewProjectDialog({
  open,
  onOpenChange,
  template,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens on the Template form with this starter selected. */
  template?: string;
}) {
  const [source, setSource] = useState<Source | null>(() => {
    if (template) return "template";
    try {
      // A Git import resumes here after the provider's sign-in.
      if (sessionStorage.getItem("texfolia.git.import")) return "git";
    } catch {
      // Session storage is optional.
    }
    return null;
  });
  const [pending, setPending] = useState(false);
  const selection = sources.find((item) => item.id === source);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent
        className="max-h-[90svh] overflow-y-auto sm:max-w-2xl"
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            {selection
              ? selection.description
              : "Choose how you’d like to begin."}
          </DialogDescription>
        </DialogHeader>
        {source ? (
          <div className="flex flex-col gap-4">
            <Button
              className="self-start"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => setSource(null)}
            >
              <IconArrowLeft />
              All options
            </Button>
            {source === "blank" && <ProjectForm onPendingChange={setPending} />}
            {source === "template" && (
              <TemplateProjectForm
                initialTemplateId={template}
                onPendingChange={setPending}
              />
            )}
            {source === "git" && <GitImport onPendingChange={setPending} />}
            {source === "files" && (
              <FilesProjectForm onPendingChange={setPending} />
            )}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {sources.map(({ id, title, description, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSource(id)}
                className="hover:bg-accent focus-visible:ring-ring flex flex-col items-start gap-3 rounded-xl border p-5 text-left transition-colors outline-none focus-visible:ring-2"
              >
                <Icon className="text-muted-foreground size-6" />
                <span className="font-medium">{title}</span>
                <span className="text-muted-foreground text-sm leading-relaxed">
                  {description}
                </span>
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
