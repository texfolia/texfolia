import { Button } from "@texfolia/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@texfolia/ui/components/context-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@texfolia/ui/components/dialog";
import { Input } from "@texfolia/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import { toast } from "@texfolia/ui/components/toast";
import { type ReactNode, useState } from "react";

import { projectNodePaths, renamedProjectNodes } from "#/lib/projects/paths";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { useProjectFiles } from "#/providers/project-files-provider";

export function ProjectNodeActions({
  node,
  nodes,
  children,
  canManage,
  onOpen,
  onCreate,
  onUpload,
  onDownload,
  onSetMain,
}: {
  children: ReactNode;
  canManage: boolean;
  onOpen: () => void;
  onCreate: (kind: "text" | "folder") => void;
  onUpload: () => void;
  onDownload: () => void;
  /** Absent when the file is, or cannot be, the main document. */
  onSetMain?: () => Promise<void>;
  node: ProjectNode;
  nodes: ProjectNode[];
}) {
  const files = useProjectFiles();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [mainError, setMainError] = useState("");
  const paths = projectNodePaths(nodes);
  const descendants = new Set([node.id]);
  for (let count = -1; count !== descendants.size;) {
    count = descendants.size;
    for (const item of nodes)
      if (item.parentId && descendants.has(item.parentId))
        descendants.add(item.id);
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div />} className="min-w-0">
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent>
        {node.kind !== "folder" && (
          <ContextMenuItem onClick={onOpen}>Open</ContextMenuItem>
        )}
        {node.kind !== "folder" && (
          <ContextMenuItem onClick={onDownload}>Download</ContextMenuItem>
        )}
        {node.kind === "folder" && canManage && (
          <>
            <ContextMenuItem onClick={() => onCreate("text")}>
              New file
            </ContextMenuItem>
            <ContextMenuItem onClick={() => onCreate("folder")}>
              New folder
            </ContextMenuItem>
            <ContextMenuItem onClick={onUpload}>Upload</ContextMenuItem>
          </>
        )}
        <ContextMenuItem
          onClick={() => {
            void navigator.clipboard
              .writeText(paths.get(node.id) || node.name)
              .catch(() =>
                setError(
                  "Use your browser’s clipboard shortcut to copy the path.",
                ),
              );
          }}
        >
          Copy path
        </ContextMenuItem>
        {canManage && onSetMain && (
          <ContextMenuItem
            onClick={() => {
              setMainError("");
              onSetMain().catch((failure: unknown) =>
                setMainError(
                  failure instanceof Error
                    ? failure.message
                    : "The main document could not be changed. Try again.",
                ),
              );
            }}
          >
            Set as main document
          </ContextMenuItem>
        )}
        {canManage && node.parentId && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              onClick={() => {
                setDeleting(false);
                setOpen(true);
              }}
            >
              Rename
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => {
                setDeleting(false);
                setOpen(true);
              }}
            >
              Move
            </ContextMenuItem>
            <ContextMenuItem
              variant="destructive"
              onClick={() => {
                setDeleting(true);
                setOpen(true);
              }}
            >
              Delete
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
      <Dialog
        open={!!mainError}
        onOpenChange={(next) => {
          if (!next) setMainError("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Main document not changed</DialogTitle>
            <DialogDescription role="alert">{mainError}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setError("");
          setDeleting(false);
        }}
      >
        <DialogContent className="p-4">
          <DialogHeader>
            <DialogTitle>
              {deleting ? "Delete" : "Manage"} {node.name}
            </DialogTitle>
            <DialogDescription>
              {deleting
                ? `This removes ${node.kind === "folder" ? "the folder and every file inside it" : "the file"}. Committed versions remain in git history. Download any content you need before continuing.`
                : "Rename this item or move it to another folder."}
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          {deleting ? (
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleting(false)}>
                Back
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setOpen(false);
                  void files.nodes
                    .delete(node.id)
                    .when("settled")
                    .then(() => {
                      if (node.kind === "folder") void files.refresh();
                    })
                    .catch((failure: unknown) => {
                      toast.add({
                        title: `Could not delete “${node.name}”`,
                        description:
                          failure instanceof Error
                            ? failure.message
                            : "The item was restored. Try again.",
                        type: "error",
                      });
                    });
                }}
              >
                Delete permanently
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                setError("");
                const data = new FormData(event.currentTarget);
                const nextName = String(data.get("name"));
                const nextParentId = String(data.get("parentId"));
                try {
                  renamedProjectNodes(
                    nodes.filter((item) => item.projectId !== "out"),
                    node.id,
                    nextName,
                    nextParentId,
                  );
                } catch (failure) {
                  setError(
                    failure instanceof Error
                      ? failure.message
                      : "The file could not be updated. Try again.",
                  );
                  return;
                }
                setOpen(false);
                void files
                  .rename(node.id, nextName, nextParentId)
                  .catch((failure: unknown) => {
                    toast.add({
                      title: `Could not update “${node.name}”`,
                      description:
                        failure instanceof Error
                          ? failure.message
                          : "The change was reverted. Try again.",
                      type: "error",
                    });
                  });
              }}
            >
              <label className="block flex flex-col gap-2 text-sm">
                <span>Name</span>
                <Input name="name" required defaultValue={node.name} />
              </label>
              <label className="block flex flex-col gap-2 text-sm">
                <span>Folder</span>
                <NativeSelect
                  aria-label="Folder"
                  name="parentId"
                  defaultValue={node.parentId ?? ""}
                  className="w-full"
                >
                  {nodes
                    .filter(
                      (item) =>
                        item.kind === "folder" && !descendants.has(item.id),
                    )
                    .map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {paths.get(item.id) || item.name}
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </label>
              <div className="flex justify-between gap-2">
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => setDeleting(true)}
                >
                  Delete…
                </Button>
                <Button type="submit">Save changes</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </ContextMenu>
  );
}
