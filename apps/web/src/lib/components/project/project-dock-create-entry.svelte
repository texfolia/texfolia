<script lang="ts">
  import {
    Dialog,
    DialogBackdrop,
    DialogContent,
    DialogTitle,
  } from "@ui-sdk/svelte/dialog";

  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  let {
    workspace,
    onCreate,
  }: {
    workspace: ProjectWorkspaceState;
    onCreate: (
      kind: "text" | "folder",
      name: string,
      groupId?: string,
    ) => Promise<void>;
  } = $props();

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

<Dialog
  open={Boolean(req)}
  onOpenChange={(open) => {
    if (!open) {
      workspace.createEntryRequest = null;
      name = "";
    }
  }}
>
  <DialogBackdrop class="fixed inset-0 z-50 bg-black/50" />
  <DialogContent
    class="border-border bg-popover fixed inset-0 z-50 m-auto h-fit w-96 max-w-[calc(100vw-2rem)] rounded-xl border p-5 shadow-xl"
  >
    <DialogTitle class="text-sm font-semibold">
      {req?.kind === "folder" ? "New folder" : "New file"}
    </DialogTitle>

    <form class="mt-3 space-y-3" onsubmit={handleSubmit}>
      <div class="grid gap-1.5">
        <label class="text-xs font-medium" for="dock-new-entry-name">
          {req?.kind === "folder" ? "New folder name" : "New file name"}
        </label>
        <input
          id="dock-new-entry-name"
          name="name"
          type="text"
          required
          bind:value={name}
          placeholder={req?.kind === "folder" ? "chapters" : "section.tex"}
          class="border-border bg-background focus:ring-ring h-8 rounded-md border px-2.5 text-xs outline-none focus:ring-2"
        />
      </div>

      <div class="flex justify-end gap-2">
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
        <Button type="submit" size="sm" disabled={submitting}>Create</Button>
      </div>
    </form>
  </DialogContent>
</Dialog>
