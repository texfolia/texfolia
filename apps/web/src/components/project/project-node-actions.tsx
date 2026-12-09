import { Button } from "@texfolia/ui/components/button";
import {
  ContextMenuItem,
  ContextMenuSeparator,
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
import { useMemo, useState } from "react";

import { renamedProjectNodes } from "#/lib/projects/paths";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { useProjectFiles } from "#/lib/workspace/project-files-provider";

/** What the file tree's one dialog shows. */
export type ProjectNodeDialog =
  | { kind: "manage" | "delete"; id: string }
  | { kind: "mainError"; message: string };

/**
 * The context menu items of one file or folder. The tree mounts a single menu
 * and fills it for the row that was right-clicked.
 */
export function ProjectNodeMenuItems({
  node,
  path,
  canManage,
  onOpen,
  onCreate,
  onUpload,
  onDownload,
  onSetMain,
  onDialog,
}: {
  node: ProjectNode;
  path: string | undefined;
  canManage: boolean;
  onOpen: () => void;
  onCreate: (kind: "text" | "folder") => void;
  onUpload: () => void;
  onDownload: () => void;
  /** Absent when the file is, or cannot be, the main document. */
  onSetMain?: () => Promise<void>;
  onDialog: (dialog: ProjectNodeDialog) => void;
}) {
  return (
    <>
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
          void navigator.clipboard.writeText(path || node.name).catch(() =>
            toast.add({
              title: "Could not copy the path",
              description:
                "Use your browser’s clipboard shortcut to copy the path.",
              type: "error",
            }),
          );
        }}
      >
        Copy path
      </ContextMenuItem>
      {canManage && onSetMain && (
        <ContextMenuItem
          onClick={() => {
            onSetMain().catch((failure: unknown) =>
              onDialog({
                kind: "mainError",
                message:
                  failure instanceof Error
                    ? failure.message
                    : "The main document could not be changed. Try again.",
              }),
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
            onClick={() => onDialog({ kind: "manage", id: node.id })}
          >
            Rename
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => onDialog({ kind: "manage", id: node.id })}
          >
            Move
          </ContextMenuItem>
          <ContextMenuItem
            variant="destructive"
            onClick={() => onDialog({ kind: "delete", id: node.id })}
          >
            Delete
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

/**
 * The file tree's one dialog: renaming, moving or deleting a node, or why the
 * main document did not change. It keeps showing its last content while it
 * closes.
 */
export function ProjectNodeDialogs({
  dialog,
  open,
  onOpenChange,
  onDialog,
  nodes,
  paths,
}: {
  dialog: ProjectNodeDialog | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDialog: (dialog: ProjectNodeDialog) => void;
  nodes: ProjectNode[];
  /** Every node's path, folders included. */
  paths: ReadonlyMap<string, string>;
}) {
  const node =
    dialog && dialog.kind !== "mainError"
      ? nodes.find((item) => item.id === dialog.id)
      : undefined;
  return (
    <Dialog
      open={open && (dialog?.kind === "mainError" || !!node)}
      onOpenChange={onOpenChange}
    >
      {dialog?.kind === "mainError" ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Main document not changed</DialogTitle>
            <DialogDescription role="alert">{dialog.message}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      ) : node ? (
        <ManageNode
          // A new node starts a new form.
          key={node.id}
          node={node}
          nodes={nodes}
          paths={paths}
          deleting={dialog?.kind === "delete"}
          onDeleting={(deleting) =>
            onDialog({ kind: deleting ? "delete" : "manage", id: node.id })
          }
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  );
}

function ManageNode({
  node,
  nodes,
  paths,
  deleting,
  onDeleting,
  onClose,
}: {
  node: ProjectNode;
  nodes: ProjectNode[];
  paths: ReadonlyMap<string, string>;
  deleting: boolean;
  onDeleting: (deleting: boolean) => void;
  onClose: () => void;
}) {
  const files = useProjectFiles();
  const [error, setError] = useState("");
  // Folders the node can move into: any but itself and its own subtree.
  const folders = useMemo(() => {
    const children = new Map<string, string[]>();
    for (const item of nodes)
      if (item.parentId) {
        const siblings = children.get(item.parentId) ?? [];
        siblings.push(item.id);
        children.set(item.parentId, siblings);
      }
    const descendants = new Set<string>();
    const pending = [node.id];
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      if (descendants.has(id)) continue;
      descendants.add(id);
      pending.push(...(children.get(id) ?? []));
    }
    return nodes.filter(
      (item) => item.kind === "folder" && !descendants.has(item.id),
    );
  }, [nodes, node.id]);
  return (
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
          <Button variant="ghost" onClick={() => onDeleting(false)}>
            Back
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onClose();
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
            onClose();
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
              {folders.map((item) => (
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
              onClick={() => onDeleting(true)}
            >
              Delete…
            </Button>
            <Button type="submit">Save changes</Button>
          </div>
        </form>
      )}
    </DialogContent>
  );
}
