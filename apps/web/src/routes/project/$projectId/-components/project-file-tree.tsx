import { IconStarFilled } from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { FileTree, FileTreeIcon } from "#/components/editor/file-tree";
import { Button } from "#/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "#/components/ui/dialog";
import {
  isMainFileCandidate,
  projectPaths,
  renamedProjectNodes,
} from "#/lib/projects";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { useProjectFiles } from "#/providers/project-files-provider";

import { ProjectNodeActions } from "./project-node-actions";

type TreeNode = {
  id: string;
  name: string;
  parentId: string | null;
  kind: "file" | "folder";
  node: ProjectNode;
};

export function ProjectFileTree({
  nodes,
  activeId,
  mainId,
  isPending,
  onOpen,
  canManage = false,
  onCreate,
  onUpload,
  onDropFiles,
  onDownload,
}: {
  onCreate: (kind: "text" | "folder", parentId: string) => void;
  onUpload: (parentId: string) => void;
  onDropFiles: (
    parentId: string,
    entries: Array<FileSystemEntry | File>,
  ) => void;
  onDownload: (node: ProjectNode) => void;
  canManage?: boolean;
  nodes: ProjectNode[];
  activeId: string | undefined;
  /** The main document, which is marked. */
  mainId?: string;
  isPending: (id: string) => boolean;
  onOpen: (node: ProjectNode, permanent: boolean) => void;
}) {
  const files = useProjectFiles();
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const paths = useMemo(() => projectPaths(nodes), [nodes]);
  const items = useMemo(
    () =>
      nodes.map((node): TreeNode => ({
        id: node.id,
        name: node.name,
        parentId: node.parentId,
        kind: node.kind === "folder" ? "folder" : "file",
        node,
      })),
    [nodes],
  );
  // Drops below the last row land in the project's root folder.
  const root = nodes.find(
    (node) => node.parentId === null && node.kind === "folder",
  );
  const generated = (node: ProjectNode) => node.projectId === "out";
  const folderOf = (id: string | null) =>
    id === null ? root : nodes.find((node) => node.id === id);

  function mainAction(node: ProjectNode) {
    const path = paths.get(node.id);
    return node.kind === "text" &&
      node.id !== mainId &&
      !generated(node) &&
      path &&
      isMainFileCandidate(path)
      ? () => files.setMainFile(path)
      : undefined;
  }

  async function move(node: ProjectNode, parentId: string) {
    setError("");
    setMoving(node.id);
    try {
      renamedProjectNodes(
        nodes.filter((item) => !generated(item)),
        node.id,
        node.name,
        parentId,
      );
      await files.rename(node.id, node.name, parentId);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The file could not be moved. Try again.",
      );
    } finally {
      setMoving(null);
    }
  }

  return (
    <>
      <FileTree
        aria-label="Project files"
        nodes={items}
        activeId={activeId}
        empty="No files in this project."
        isDisabled={({ id }) => isPending(id) || moving === id}
        onOpen={({ node }, { permanent }) => onOpen(node, permanent)}
        canMove={({ node }) =>
          canManage && node.parentId !== null && !generated(node) && !moving
        }
        canDrop={(parentId) => {
          const folder = folderOf(parentId);
          return canManage && !!folder && !generated(folder) && !moving;
        }}
        onMove={({ node }, parentId) => {
          const folder = folderOf(parentId);
          if (folder && folder.id !== node.parentId) void move(node, folder.id);
        }}
        onDropFiles={(parentId, entries) => {
          const folder = folderOf(parentId);
          if (folder) onDropFiles(folder.id, entries);
        }}
        icon={({ name, kind }, open) => (
          <FileTreeIcon name={name} kind={kind} expanded={open} />
        )}
        title={({ node }) =>
          node.id === mainId ? `${node.name} (main document)` : node.name
        }
        decoration={({ id }) =>
          id === mainId && (
            <IconStarFilled
              aria-hidden="true"
              className="text-muted-foreground size-3!"
            />
          )
        }
        wrapItem={({ node }, item) => (
          <ProjectNodeActions
            node={node}
            nodes={nodes}
            canManage={
              canManage &&
              !generated(node) &&
              !isPending(node.id) &&
              moving !== node.id
            }
            onOpen={() => onOpen(node, true)}
            onDownload={() => onDownload(node)}
            onCreate={(kind) => onCreate(kind, node.id)}
            onUpload={() => onUpload(node.id)}
            onSetMain={mainAction(node)}
          >
            {item}
          </ProjectNodeActions>
        )}
      />
      <Dialog
        open={!!error}
        onOpenChange={(open) => {
          if (!open) setError("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move failed</DialogTitle>
            <DialogDescription role="alert">{error}</DialogDescription>
          </DialogHeader>
          <Button variant="ghost" onClick={() => setError("")}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
