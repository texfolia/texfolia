import { useMutation } from "@tanstack/react-query";
import type { FormEvent } from "react";

import { Button } from "#components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import {} from "#components/ui/dialog.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Input } from "#components/ui/input.tsx";
import { changeProjectNode } from "#lib/projects/files.functions.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

export function ProjectDockCreateEntry() {
  const workspace = useWorkspace();
  const request = useWorkspaceState((state) => state.createEntryRequest);
  const isFolder = request?.kind === "folder";
  const close = () => workspace.update({ createEntryRequest: null });

  const create = useMutation({
    mutationFn: async (name: string) => {
      if (!request) return;
      const nodeId = await changeProjectNode({
        data: {
          projectId: workspace.projectId,
          action: "create",
          kind: request.kind,
          parentId: request.parentId,
          name,
        },
      });
      await workspace.refresh();
      if (nodeId) workspace.openFile(nodeId, true, request.groupId);
    },
    onSuccess: close,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    if (typeof name === "string" && name.trim()) create.mutate(name.trim());
  }

  return (
    <Dialog
      open={Boolean(request)}
      onOpenChange={(open) => {
        if (open) return;
        close();
        create.reset();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isFolder ? "New folder" : "New file"}</DialogTitle>
        </DialogHeader>
        <form
          id="dock-create-entry-form"
          className="flex flex-col gap-2"
          onSubmit={submit}
        >
          <Field>
            <FieldLabel>
              {isFolder ? "New folder name" : "New file name"}
            </FieldLabel>
            <Input
              name="name"
              required
              placeholder={isFolder ? "chapters" : "section.tex"}
            />
            {create.isError && (
              <p className="text-destructive text-sm" role="alert">
                {requestErrorMessage(
                  create.error,
                  "Could not create it. Try again.",
                )}
              </p>
            )}
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="dock-create-entry-form"
            loading={create.isPending}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
