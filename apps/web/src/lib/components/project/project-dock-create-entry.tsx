import { useMutation } from "@tanstack/react-query";
import type { FormEvent } from "react";

import { Button } from "#lib/components/ui/button.tsx";
import * as Dialog from "#lib/components/ui/dialog.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { changeProjectNode } from "#lib/projects/files.functions.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

import styles from "./project-panels.module.css";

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
    <Dialog.Root
      open={Boolean(request)}
      onOpenChange={(open) => {
        if (open) return;
        close();
        create.reset();
      }}
    >
      <Dialog.Backdrop />
      <Dialog.Content width="24rem">
        <Dialog.Header>
          <Dialog.Title>{isFolder ? "New folder" : "New file"}</Dialog.Title>
        </Dialog.Header>
        <Dialog.Body>
          <form
            id="dock-create-entry-form"
            className={styles.stack}
            onSubmit={submit}
          >
            <Field.Root>
              <Field.Label>
                {isFolder ? "New folder name" : "New file name"}
              </Field.Label>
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
            </Field.Root>
          </form>
        </Dialog.Body>
        <Dialog.Footer>
          <Button type="button" size="sm" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="dock-create-entry-form"
            size="sm"
            loading={create.isPending}
          >
            Create
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  );
}
