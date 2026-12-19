import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createSignal, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { changeFile } from "~/data/files";
import { useProject } from "~/providers/project-provider";

export type DockEntryRequest = {
  kind: "text" | "folder";
  groupId?: string;
};

export function ProjectDockCreateEntry(props: {
  request: DockEntryRequest | undefined;
  onClose: () => void;
}) {
  const project = useProject();

  return (
    <Show when={props.request} keyed>
      {(request) => {
        const [saving, setSaving] = createSignal(false);
        const [error, setError] = createSignal("");
        const title = request.kind === "folder" ? "New folder" : "New file";

        async function submit(
          event: SubmitEvent & { currentTarget: HTMLFormElement },
        ) {
          event.preventDefault();
          const root = project.state.nodes.find(
            (node) => node.parentId === null,
          );
          if (saving() || !root || !project.state.canWrite) return;
          const name = String(
            new FormData(event.currentTarget).get("name") ?? "",
          ).trim();
          if (!name) return;
          const id = crypto.randomUUID();
          setSaving(true);
          setError("");
          try {
            await changeFile({
              type: "create",
              projectId: project.id,
              parentId: root.id,
              id,
              kind: request.kind,
              name,
            });
            await project.refreshFiles();
            if (request.kind === "text")
              project.openFile(id, true, request.groupId);
            props.onClose();
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not create the entry.",
            );
          } finally {
            setSaving(false);
          }
        }

        return (
          <Dialog
            open
            onOpenChange={(open, details) => {
              if (open) return;
              if (saving()) details.cancel();
              else props.onClose();
            }}
          >
            <DialogContent class="w-96 max-w-[calc(100vw-2rem)]">
              <DialogTitle>{title}</DialogTitle>
              <form class="grid gap-4" onSubmit={submit}>
                <Field>
                  <FieldLabel>Name</FieldLabel>
                  <Input name="name" required disabled={saving()} />
                </Field>
                <Show when={error()}>
                  <p role="alert" class="text-destructive text-sm">
                    {error()}
                  </p>
                </Show>
                <div class="flex justify-end gap-2">
                  <DialogClose disabled={saving()}>Cancel</DialogClose>
                  <Button type="submit" disabled={saving()}>
                    Create
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        );
      }}
    </Show>
  );
}
