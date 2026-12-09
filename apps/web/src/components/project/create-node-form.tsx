import { Button } from "@texfolia/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@texfolia/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import { type Ref, useId, useImperativeHandle, useState } from "react";
import * as v from "valibot";

import { newProjectNodePath, projectNodePaths } from "#/lib/projects/paths";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { nodeNameSchema } from "#/lib/projects/project.schema";
import { useProjectFiles } from "#/lib/workspace/project-files-provider";

export type CreateNodeHandle = {
  start: (kind: "text" | "folder", parentId?: string) => void;
};

export function CreateNodeForm({
  ref,
  nodes,
  activeId,
  onCreated,
}: {
  ref?: Ref<CreateNodeHandle>;
  nodes: ProjectNode[];
  activeId: string | undefined;
  onCreated: (node: ProjectNode, permanent: boolean) => void;
}) {
  const files = useProjectFiles();
  const id = useId();
  const [kind, setKind] = useState<"text" | "folder" | null>(null);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const folders = nodes.filter(
    (node) =>
      node.kind === "folder" && !files.nodes.get(node.id)?.$hasPendingWrites,
  );
  const folderPaths = projectNodePaths(nodes);

  function start(nextKind: "text" | "folder", targetParentId?: string) {
    const active = nodes.find((node) => node.id === activeId);
    const parent = active?.kind === "folder" ? active.id : active?.parentId;
    setParentId(
      targetParentId ??
        parent ??
        folders.find((node) => node.parentId === null)?.id ??
        folders[0]?.id ??
        "",
    );
    setName("");
    setError(null);
    setKind(nextKind);
  }

  useImperativeHandle(ref, () => ({ start }));
  if (!kind) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) setKind(null);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {kind === "text" ? "New file" : "New folder"}
          </DialogTitle>
          <DialogDescription>
            Choose a name and folder in this project.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex w-full flex-col gap-3 p-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            const parsed = v.safeParse(nodeNameSchema, name);
            if (!parsed.success) {
              setError(parsed.issues[0]?.message ?? "Enter a valid name.");
              return;
            }
            try {
              newProjectNodePath(nodes, parentId, parsed.output);
            } catch (error) {
              setError(
                error instanceof Error ? error.message : "Enter a valid path.",
              );
              return;
            }
            if (
              nodes.some(
                (node) =>
                  node.parentId === parentId &&
                  node.name.toLowerCase() === parsed.output.toLowerCase(),
              )
            ) {
              setError("A file or folder with this name already exists here.");
              return;
            }
            setError(null);
            setPending(true);
            try {
              const node = await files.create({
                kind,
                parentId,
                name: parsed.output,
              });
              setKind(null);
              if (node.kind === "text") onCreated(node, true);
            } catch (error) {
              setError(
                error instanceof Error
                  ? `Could not create this item. ${error.message}`
                  : "Could not create this item. Check your connection and try again.",
              );
            } finally {
              setPending(false);
            }
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>
              {kind === "text" ? "File name" : "Folder name"}
            </FieldLabel>
            <Input
              id={`${id}-name`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={kind === "text" ? "chapter.tex" : "chapters"}
              autoFocus
              disabled={pending}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-parent`}>In folder</FieldLabel>
            <NativeSelect
              id={`${id}-parent`}
              value={parentId}
              onChange={(event) => setParentId(event.target.value)}
              disabled={pending}
              className="w-full"
            >
              {folders.map((folder) => (
                <NativeSelectOption key={folder.id} value={folder.id}>
                  {folderPaths.get(folder.id) || folder.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {error && (
            <FieldError id={`${id}-error`} role="alert">
              {error}
            </FieldError>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              {pending
                ? "Creating…"
                : kind === "text"
                  ? "Create file"
                  : "Create folder"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => setKind(null)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
