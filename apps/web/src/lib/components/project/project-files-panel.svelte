<script lang="ts">
  import {
    ChevronRight,
    File,
    FileOutput,
    Folder,
    FolderOpen,
  } from "@lucide/svelte";

  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Menu from "#lib/components/ui/menu/index.ts";
  import * as Tree from "#lib/components/ui/tree/index.ts";
  import {
    changeProjectNode,
    uploadProjectFiles,
  } from "#lib/projects/nodes.remote.ts";
  import type {
    ProjectWorkspaceState,
    WorkspaceNode,
  } from "#lib/projects/workspace-state.svelte.ts";
  import { remoteErrorMessage } from "#lib/remote-error.ts";
  import { hasSourcePreview } from "#lib/source-files.ts";

  import styles from "./project-files-panel.module.css";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  type TreeNode = WorkspaceNode & { children: TreeNode[] };

  let renamingId = $state<string | null>(null);
  let renameValue = $state("");
  let cutNodeId = $state<string | null>(null);
  let dropFolderId = $state<string | null>(null);
  let pendingDelete = $state<WorkspaceNode | null>(null);
  let uploadInput: HTMLInputElement | undefined = $state();
  let uploadParentId = $state<string | null>(null);
  let collapsedFolders = $state<string[]>([]);
  const expandedFolders = $derived(
    workspace.nodes.flatMap(({ id, kind }) =>
      kind === "folder" && !collapsedFolders.includes(id) ? [id] : [],
    ),
  );

  async function change(work: Promise<unknown>, done = "") {
    try {
      await work;
      workspace.statusText = done;
      return true;
    } catch (cause) {
      workspace.statusText = remoteErrorMessage(
        cause,
        "Could not change files",
      );
      return false;
    }
  }

  async function moveNode(
    nodeId: string,
    target: { name: string } | { parentId: string | null },
  ) {
    const moved = await change(
      changeProjectNode({
        projectId: workspace.projectId,
        action: "move",
        nodeId,
        ...target,
      }),
    );
    const node = workspace.filesById.get(nodeId);
    if (moved && node) workspace.renamePanelTitle(nodeId, node.path);
  }

  function expand(folderId: string | null) {
    collapsedFolders = collapsedFolders.filter((id) => id !== folderId);
  }

  async function uploadFiles(files: FileList, parentId: string | null) {
    const uploaded = await change(
      uploadProjectFiles({
        projectId: workspace.projectId,
        parentId,
        files: [...files],
      }),
      "Upload complete",
    );
    if (uploaded) expand(parentId);
  }

  async function duplicateNode(node: WorkspaceNode) {
    if (node.kind !== "text") return;
    const [, stem = node.name, extension = ""] =
      /^(.+)(\.[^.]+)$/.exec(node.name) ?? [];
    await change(
      workspace.loadText(node).then((content) =>
        changeProjectNode({
          projectId: workspace.projectId,
          action: "create",
          name: `${stem}-copy${extension}`,
          parentId: node.parentId,
          content,
        }),
      ),
    );
  }

  async function moveNodeToParent(
    nodeId: string,
    targetParentId: string | null,
  ) {
    await moveNode(nodeId, { parentId: targetParentId });
    expand(targetParentId);
  }

  function folderIdAtPoint(x: number, y: number): string | null {
    for (const el of document.elementsFromPoint(x, y)) {
      const match = el.closest<HTMLElement>("[data-folder-id]");
      if (match?.dataset.folderId) return match.dataset.folderId;
    }
    return null;
  }

  function handleTreePointerDown(e: PointerEvent) {
    if (e.button !== 0 || !workspace.canWrite) return;
    const targetEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-node-id]",
    );
    const movingId = targetEl?.dataset.nodeId;
    if (!movingId) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let cancelled = false;
    const cleanup = () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
    };
    const onCancel = () => {
      cancelled = true;
      dropFolderId = null;
      cleanup();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onCancel();
    };
    const onPointerMove = (ev: PointerEvent) => {
      const folderId = folderIdAtPoint(ev.clientX, ev.clientY);
      dropFolderId = folderId && folderId !== movingId ? folderId : null;
    };
    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 4;
      const targetId =
        dropFolderId ??
        (moved ? folderIdAtPoint(ev.clientX, ev.clientY) : null);
      dropFolderId = null;
      cleanup();
      if (!cancelled && targetId && movingId !== targetId) {
        void moveNodeToParent(movingId, targetId);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onCancel, true);
  }

  const tree = $derived.by(() => {
    const map = new Map<string, TreeNode>();
    for (const node of workspace.nodes) {
      map.set(node.id, { ...node, children: [] });
    }
    const roots: TreeNode[] = [];
    for (const item of map.values()) {
      if (item.parentId && map.has(item.parentId)) {
        map.get(item.parentId)!.children.push(item);
      } else {
        roots.push(item);
      }
    }
    const sortNodes = (list: TreeNode[]) => {
      list.sort((a, b) => {
        if (a.kind === "folder" && b.kind !== "folder") return -1;
        if (a.kind !== "folder" && b.kind === "folder") return 1;
        return a.name.localeCompare(b.name);
      });
      for (const n of list) sortNodes(n.children);
    };
    sortNodes(roots);
    return roots;
  });

  function startRename(node: WorkspaceNode) {
    renamingId = node.id;
    renameValue = node.name;
  }

  async function commitRename(node: WorkspaceNode) {
    const trimmed = renameValue.trim();
    renamingId = null;
    if (!trimmed || trimmed === node.name) return;
    await moveNode(node.id, { name: trimmed });
  }

  function triggerUpload(parentId: string | null) {
    uploadParentId = parentId;
    uploadInput?.click();
  }

  async function handleFileInput(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      await uploadFiles(input.files, uploadParentId);
      input.value = "";
    }
  }

  function handleFileDragOver(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes("Files")) return;
    event.preventDefault();
    transfer.dropEffect = workspace.canWrite ? "copy" : "none";
    if (workspace.canWrite) {
      dropFolderId = folderIdAtPoint(event.clientX, event.clientY);
    }
  }

  function handleFileDragLeave(event: DragEvent) {
    if (
      event.currentTarget instanceof Element &&
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return;
    if (event.dataTransfer?.types.includes("Files")) dropFolderId = null;
  }

  async function handleFileDrop(event: DragEvent) {
    const transfer = event.dataTransfer;
    if (!transfer?.types.includes("Files")) return;
    event.preventDefault();
    const parentId = folderIdAtPoint(event.clientX, event.clientY);
    dropFolderId = null;
    if (workspace.canWrite && transfer.files.length) {
      await uploadFiles(transfer.files, parentId);
    }
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  function handleTreeKeyDown(e: KeyboardEvent) {
    if (renamingId) return;
    const selectedId = workspace.fileSelection[0];
    if (!selectedId) return;
    const node = workspace.filesById.get(selectedId);
    if (!node) return;
    if (e.key === "F2" && workspace.canWrite) {
      e.preventDefault();
      startRename(node);
    } else if (
      (e.key === "Delete" ||
        ((e.metaKey || e.ctrlKey) && e.key === "Backspace")) &&
      workspace.canWrite
    ) {
      e.preventDefault();
      pendingDelete = node;
    } else if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "d" &&
      workspace.canWrite
    ) {
      e.preventDefault();
      void duplicateNode(node);
    } else if (
      (e.metaKey || e.ctrlKey) &&
      e.altKey &&
      e.key.toLowerCase() === "c"
    ) {
      e.preventDefault();
      copyText(node.path);
    }
  }
</script>

{#snippet renderNodes(items: TreeNode[])}
  {#each items as node (node.id)}
    {const isFolder = $derived(node.kind === "folder")}
    {const selected = $derived(workspace.fileSelection.includes(node.id))}
    <Menu.Root>
      <Menu.ContextTrigger class={styles.contextTrigger}>
        <Tree.Item value={node.id} branch={isFolder}>
          <Tree.Label
            data-node-id={node.id}
            data-folder-id={isFolder ? node.id : undefined}
            data-selected={selected ? "" : undefined}
            data-drop-target={isFolder && dropFolderId === node.id
              ? ""
              : undefined}
            class={styles.row}
            onclick={(e) => {
              workspace.fileSelection = [node.id];
              if (!isFolder && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
                workspace.openFile(node.id, false);
              }
            }}
            ondblclick={() => {
              if (!isFolder) workspace.openFile(node.id, true);
            }}
            onpointerdown={(e) => {
              if (!isFolder) workspace.dragFile(node, e, e.currentTarget);
            }}
          >
            {#if isFolder}
              <Tree.Indicator class={styles.indicator}>
                <ChevronRight aria-hidden="true" />
              </Tree.Indicator>
              {#if expandedFolders.includes(node.id)}
                <FolderOpen class={styles.icon} aria-hidden="true" />
              {:else}
                <Folder class={styles.icon} aria-hidden="true" />
              {/if}
            {:else}
              <span class={styles.spacer}></span>
              <File class={styles.icon} aria-hidden="true" />
            {/if}

            {#if renamingId === node.id}
              <input
                type="text"
                aria-label="Rename {node.name}"
                bind:value={renameValue}
                class={styles.renameInput}
                onclick={(e) => e.stopPropagation()}
                onblur={() => commitRename(node)}
                onkeydown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") commitRename(node);
                  if (e.key === "Escape") renamingId = null;
                }}
              />
            {:else}
              <span
                class={styles.name}
                data-node-id={node.id}
                data-folder-id={isFolder ? node.id : undefined}
              >
                {node.name}
              </span>
              {#if workspace.buffers[node.id]?.dirty}
                <span
                  class={styles.dirtyDot}
                  title="Unsaved changes"
                  aria-hidden="true"
                ></span>
              {/if}
            {/if}
          </Tree.Label>

          {#if isFolder}
            <Tree.Group class={styles.group}>
              {@render renderNodes(node.children)}
            </Tree.Group>
          {/if}
        </Tree.Item>
      </Menu.ContextTrigger>

      <Menu.Content>
        <div class={styles.menuHeader}>{node.name}</div>
        <Menu.Separator />
        {#if !isFolder}
          <Menu.Item
            value="open"
            onSelect={() => workspace.openFile(node.id, true)}
          >
            Open
          </Menu.Item>
          {#if hasSourcePreview(node.path)}
            <Menu.Item
              value="preview"
              onSelect={() => workspace.previewSource(node.id)}
            >
              Preview source
            </Menu.Item>
          {/if}
        {/if}
        {#if workspace.canWrite}
          <Menu.Item
            value="new-file"
            onSelect={() => {
              workspace.createEntryRequest = { kind: "text" };
            }}
          >
            New file…
          </Menu.Item>
          <Menu.Item
            value="new-folder"
            onSelect={() => {
              workspace.createEntryRequest = { kind: "folder" };
            }}
          >
            New folder…
          </Menu.Item>
          <Menu.Item
            value="upload"
            onSelect={() => triggerUpload(isFolder ? node.id : node.parentId)}
          >
            Upload files…
          </Menu.Item>
          <Menu.Separator />
          {#if node.kind === "text"}
            <Menu.Item value="duplicate" onSelect={() => duplicateNode(node)}>
              Duplicate
            </Menu.Item>
          {/if}
        {/if}
        <Menu.Item value="copy-path" onSelect={() => copyText(node.path)}>
          Copy path
        </Menu.Item>
        <Menu.Item value="copy-name" onSelect={() => copyText(node.name)}>
          Copy name
        </Menu.Item>
        {#if !isFolder}
          <Menu.Item
            value="download"
            onSelect={() => {
              window.open(
                `/api/sources/${workspace.projectId}/${node.id}`,
                "_blank",
              );
            }}
          >
            Download
          </Menu.Item>
        {/if}
        {#if workspace.canWrite}
          <Menu.Separator />
          <Menu.Item
            value="cut"
            onSelect={() => {
              cutNodeId = node.id;
            }}
          >
            Cut
          </Menu.Item>
          {#if cutNodeId && cutNodeId !== node.id}
            <Menu.Item
              value="paste"
              onSelect={async () => {
                const movingId = cutNodeId;
                if (!movingId) return;
                cutNodeId = null;
                await moveNodeToParent(
                  movingId,
                  isFolder ? node.id : node.parentId,
                );
              }}
            >
              Paste
            </Menu.Item>
          {/if}
          <Menu.Item value="rename" onSelect={() => startRename(node)}>
            Rename…
          </Menu.Item>
          <Menu.Item
            value="delete"
            variant="destructive"
            onSelect={() => {
              pendingDelete = node;
            }}
          >
            Delete
          </Menu.Item>
        {/if}
      </Menu.Content>
    </Menu.Root>
  {/each}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class={styles.root}
  role="region"
  aria-label="Project files"
  onkeydown={handleTreeKeyDown}
  onpointerdown={handleTreePointerDown}
  ondragover={handleFileDragOver}
  ondragleave={handleFileDragLeave}
  ondrop={handleFileDrop}
>
  <input
    bind:this={uploadInput}
    type="file"
    multiple
    class={styles.hiddenInput}
    onchange={handleFileInput}
  />

  <div class={styles.scroll}>
    <Tree.Root
      aria-label="Project files"
      expanded={expandedFolders}
      onExpandedChange={(next) => {
        collapsedFolders = workspace.nodes.flatMap(({ id, kind }) =>
          kind === "folder" && !next.includes(id) ? [id] : [],
        );
      }}
    >
      {@render renderNodes(tree)}
      {#each workspace.outputPaths as path (path)}
        <Tree.Item value={`output:${path}`} branch={false}>
          <Tree.Label
            class={styles.row}
            onclick={() => workspace.openOutput(path, false)}
            ondblclick={() => workspace.openOutput(path, true)}
            onpointerdown={(e) =>
              workspace.dragOutput(path, e, e.currentTarget)}
          >
            <FileOutput class={styles.icon} aria-hidden="true" />
            <span class={styles.name}>{path}</span>
            <Badge variant="secondary" size="sm">output</Badge>
          </Tree.Label>
        </Tree.Item>
      {/each}
    </Tree.Root>
  </div>
</div>

<AlertDialog.Root
  open={Boolean(pendingDelete)}
  onOpenChange={(open) => {
    if (!open) pendingDelete = null;
  }}
>
  <AlertDialog.Backdrop />
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Delete {pendingDelete?.path ?? ""}?</AlertDialog.Title>
      <AlertDialog.Description>
        This permanently removes {pendingDelete?.path ?? "this item"} from the project.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Close>
        {#snippet render({ props })}
          <Button {...props} variant="outline" size="sm">Cancel</Button>
        {/snippet}
      </AlertDialog.Close>
      <Button
        variant="destructive"
        size="sm"
        onclick={async () => {
          const target = pendingDelete;
          pendingDelete = null;
          if (!target) return;
          await change(
            changeProjectNode({
              projectId: workspace.projectId,
              action: "delete",
              nodeId: target.id,
            }),
          );
        }}
      >
        Delete
      </Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
