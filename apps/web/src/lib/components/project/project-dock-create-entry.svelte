<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
    onCreate: (
      kind: "text" | "folder",
      name: string,
      groupId?: string,
    ) => Promise<void>;
  }

  let { workspace, onCreate }: Props = $props();

  let name = $state("");
  let submitting = $state(false);

  const req = $derived(workspace.createEntryRequest);

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!req || !name.trim() || submitting) return;
    submitting = true;
    try {
      await onCreate(req.kind, name.trim(), req.groupId);
      name = "";
      workspace.createEntryRequest = null;
    } finally {
      submitting = false;
    }
  }
</script>

<Dialog.Root
  open={Boolean(req)}
  onOpenChange={(open) => {
    if (!open) {
      workspace.createEntryRequest = null;
      name = "";
    }
  }}
>
  <Dialog.Backdrop />
  <Dialog.Content width="24rem">
    <Dialog.Header>
      <Dialog.Title>
        {req?.kind === "folder" ? "New folder" : "New file"}
      </Dialog.Title>
    </Dialog.Header>
    <Dialog.Body>
      <form
        id="dock-create-entry-form"
        class={styles.stack}
        onsubmit={handleSubmit}
      >
        <Field.Root>
          <Field.Label>
            {req?.kind === "folder" ? "New folder name" : "New file name"}
          </Field.Label>
          <Input
            name="name"
            required
            bind:value={name}
            placeholder={req?.kind === "folder" ? "chapters" : "section.tex"}
          />
        </Field.Root>
      </form>
    </Dialog.Body>
    <Dialog.Footer>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onclick={() => {
          workspace.createEntryRequest = null;
          name = "";
        }}
      >
        Cancel
      </Button>
      <Button
        type="submit"
        form="dock-create-entry-form"
        size="sm"
        loading={submitting}
      >
        Create
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
