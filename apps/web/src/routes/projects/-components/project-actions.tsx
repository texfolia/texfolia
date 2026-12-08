import {
  IconArrowUpRight,
  IconCopy,
  IconDots,
  IconDownload,
  IconPencil,
  IconTag,
  IconTrash,
  IconUsers,
  IconUserShare,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@texfolia/ui/components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@texfolia/ui/components/dropdown-menu";
import { Input } from "@texfolia/ui/components/input";
import { Label } from "@texfolia/ui/components/label";
import { toast } from "@texfolia/ui/components/toast";
import { lazy, Suspense, useId, useState } from "react";
import * as v from "valibot";

import { projectPaths } from "#/lib/projects/paths";
import {
  duplicateProject,
  getProject,
  type Project,
} from "#/lib/projects/project.functions";
import {
  projectTagsSchema,
  renameProjectSchema,
} from "#/lib/projects/project.schema";
import { downloadFile, fetchSource } from "#/lib/storage/browser";
import { useProjects } from "#/routes/projects/-components/projects-provider";

import { DeleteProjectButton } from "./delete-project-button";
import { TransferProject } from "./transfer-project";

const ProjectAccessPanel = lazy(async () => ({
  default: (
    await import("#/routes/project/$projectId/-components/project-collaboration")
  ).ProjectAccessPanel,
}));

type Action = "rename" | "tags" | "share" | "transfer" | "delete";
function EditProject({
  project,
  mode,
  onClose,
}: {
  project: Project;
  mode: "rename" | "tags";
  onClose: () => void;
}) {
  const store = useProjects();
  const id = useId();
  const [value, setValue] = useState(
    mode === "tags" ? project.tags.join(", ") : project.name,
  );
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === "tags" ? "Edit your tags" : "Rename project"}
          </DialogTitle>
          <DialogDescription>
            {mode === "tags"
              ? "These labels are private to you. Separate tags with commas; up to 12 tags, 32 characters each."
              : `Choose a new name for “${project.name}”.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            if (mode === "tags") {
              const parsed = v.safeParse(projectTagsSchema, {
                projectId: project.id,
                tags: value
                  .split(",")
                  .map((tag) => tag.trim())
                  .filter(Boolean),
              });
              if (!parsed.success) {
                setError(
                  "Could not save tags. Use up to 12 tags of 32 characters and try again.",
                );
                return;
              }
              onClose();
              void store.setTags(project.id, parsed.output.tags).catch(() => {
                toast.add({
                  title: "Could not save tags",
                  description: "Your changes were reverted. Please try again.",
                  type: "error",
                });
              });
              return;
            }
            const parsed = v.safeParse(renameProjectSchema, {
              projectId: project.id,
              name: value,
            });
            if (!parsed.success) {
              setError("Could not rename project. Try a different name.");
              return;
            }
            onClose();
            void store.rename(project.id, parsed.output.name).catch(() => {
              toast.add({
                title: "Could not rename project",
                description: "The project name was reverted. Please try again.",
                type: "error",
              });
            });
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor={id}>
              {mode === "tags" ? "Your tags" : "Project name"}
            </Label>
            <Input
              id={id}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              required={mode === "rename"}
              placeholder={mode === "tags" ? "research, draft" : "Project name"}
            />
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save changes</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProjectActions({ project }: { project: Project }) {
  const [action, setAction] = useState<Action | null>(null);
  const [pending, setPending] = useState(false);
  const store = useProjects();
  async function download() {
    if (pending) return;
    setPending(true);
    try {
      const details = await getProject({ data: { projectId: project.id } });
      const files = [];
      for (const [nodeId, path] of projectPaths(details.nodes)) {
        const response = await fetchSource(project.id, nodeId, path);
        files.push({ path, blob: await response.blob() });
      }
      const { createZip } = await import("#/lib/storage/zip");
      downloadFile(await createZip(files), `${project.name}.zip`);
    } catch {
      toast.add({
        title: "Could not download project",
        description: "Please try again.",
        type: "error",
      });
    } finally {
      setPending(false);
    }
  }
  async function duplicate() {
    if (pending) return;
    setPending(true);
    const id = toast.add({
      title: `Duplicating “${project.name}”…`,
      type: "loading",
      timeout: 0,
    });
    try {
      const copy = await duplicateProject({ data: { projectId: project.id } });
      toast.update(id, {
        title: `Created “${copy.name}”`,
        type: "success",
        timeout: 5000,
      });
    } catch {
      toast.update(id, {
        title: "Could not duplicate project",
        description: "Please try again.",
        type: "error",
        timeout: 5000,
      });
      return;
    } finally {
      setPending(false);
    }
    await store.refresh().catch(() => {});
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" />}
          aria-label={`Actions for ${project.name}`}
          disabled={pending}
        >
          <IconDots />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem
            render={
              <Link
                to="/project/$projectId"
                params={{ projectId: project.id }}
              />
            }
          >
            <IconArrowUpRight />
            Open
          </DropdownMenuItem>
          {project.canWrite && (
            <DropdownMenuItem onClick={() => setAction("rename")}>
              <IconPencil />
              Rename
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setAction("tags")}>
            <IconTag />
            Your tags
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setAction("share")}>
            <IconUsers />
            Share
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void download()}>
            <IconDownload />
            Download ZIP
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void duplicate()}>
            <IconCopy />
            Duplicate
          </DropdownMenuItem>
          {project.canManage && (
            <>
              <DropdownMenuItem onClick={() => setAction("transfer")}>
                <IconUserShare />
                Transfer ownership
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setAction("delete")}
              >
                <IconTrash />
                Move to trash
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {(action === "rename" || action === "tags") && (
        <EditProject
          project={project}
          mode={action}
          onClose={() => setAction(null)}
        />
      )}
      {action === "share" && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) {
              setAction(null);
              void store.refresh();
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Share project</DialogTitle>
              <DialogDescription>
                Manage access to “{project.name}”.
              </DialogDescription>
            </DialogHeader>
            <Suspense
              fallback={
                <p className="text-muted-foreground py-4 text-sm">
                  Loading sharing settings…
                </p>
              }
            >
              <ProjectAccessPanel projectId={project.id} />
            </Suspense>
          </DialogContent>
        </Dialog>
      )}
      {action === "transfer" && (
        <TransferProject project={project} onClose={() => setAction(null)} />
      )}
      <DeleteProjectButton
        project={project}
        open={action === "delete"}
        onOpenChange={(next) => {
          if (!next) setAction(null);
        }}
      />
    </>
  );
}
