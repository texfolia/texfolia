<script lang="ts">
  import {
    ChevronRight,
    File,
    FileOutput,
    Folder,
    FolderOpen,
  } from "@lucide/svelte";
  import {
    AlertDialog,
    AlertDialogBackdrop,
    AlertDialogClose,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
  } from "@ui-sdk/svelte/alert-dialog";
  import {
    Menu,
    MenuContent,
    MenuContextTrigger,
    MenuItem,
    MenuSeparator,
  } from "@ui-sdk/svelte/menu";
  import {
    Tree,
    TreeGroup,
    TreeItem,
    TreeItemIndicator,
    TreeItemLabel,
  } from "@ui-sdk/svelte/tree";

  import Button from "#lib/components/ui/button.svelte";
  import type {
    ProjectWorkspaceState,
    WorkspaceNode,
  } from "#lib/projects/workspace-state.svelte.ts";
  import { hasSourcePreview } from "#lib/source-files.ts";

  let {
    workspace,
    onCreateNode,
    onRenameNode,
    onDeleteNode,
    onUploadFiles,
    onDuplicateNode,
  }: {
    workspace: ProjectWorkspaceState;
    onCreateNode: (
      kind: "text" | "folder",
      name: string,
      parentId: string | null,
    ) => Promise<void>;
    onRenameNode: (nodeId: string, name: string) => Promise<void>;
    onDeleteNode: (nodeId: string) => Promise<void>;
    onUploadFiles: (files: FileList, parentId: string | null) => Promise<void>;
    onDuplicateNode: (node: WorkspaceNode) => Promise<void>;
  } = $props();

  type TreeNode = WorkspaceNode & { children: TreeNode[] };

  let renamingId = $state<string | null>(null);
  let renameValue = $state("");
  let cutNodeId = $state<string | null>(null);
  let dropFolderId = $state<string | null>(null);
  let pendingDelete = $state<WorkspaceNode | null>(null);

  async function moveNodeToParent(
    nodeId: string,
    targetParentId: string | null,
  ) {
    const res = await fetch(`/api/projects/${workspace.projectId}/nodes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId, parentId: targetParentId }),
    });
    if (!res.ok) return;
    const payload = (await res.json()) as { nodes?: WorkspaceNode[] };
    if (payload.nodes) {
      workspace.nodes = payload.nodes;
      const moved = payload.nodes.find((n) => n.id === nodeId);
      if (moved) workspace.renamePanelTitle(nodeId, moved.path);
      if (targetParentId && !expandedFolders.includes(targetParentId)) {
        expandedFolders = [...expandedFolders, targetParentId];
      }
    }
  }

  function handleTreePointerDown(e: PointerEvent) {
    if (e.button !== 0 || !workspace.canWrite) return;
    const targetEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-node-id]",
    );
    const movingId = targetEl?.dataset.nodeId;
    if (!movingId) return;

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
      if (ev.key === "Escape") {
        onCancel();
      }
    };
    const onPointerMove = (ev: PointerEvent) => {
      let folderId: string | null = null;
      for (const el of document.elementsFromPoint(ev.clientX, ev.clientY)) {
        const match = el.closest<HTMLElement>("[data-folder-id]");
        if (match?.dataset.folderId) {
          folderId = match.dataset.folderId;
          break;
        }
      }
      dropFolderId = folderId && folderId !== movingId ? folderId : null;
    };
    const onPointerUp = () => {
      const targetId = dropFolderId;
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
  let uploadInput: HTMLInputElement | undefined = $state();
  let uploadParentId = $state<string | null>(null);
  let expandedFolders = $state<string[]>([]);
  const seenFolders = new Set<string>();

  $effect(() => {
    const added: string[] = [];
    for (const node of workspace.nodes) {
      if (node.kind === "folder" && !seenFolders.has(node.id)) {
        seenFolders.add(node.id);
        added.push(node.id);
      }
    }
    if (added.length > 0) {
      expandedFolders = [...new Set([...expandedFolders, ...added])];
    }
  });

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
    await onRenameNode(node.id, trimmed);
  }

  function triggerUpload(parentId: string | null) {
    uploadParentId = parentId;
    uploadInput?.click();
  }

  async function handleFileInput(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      await onUploadFiles(input.files, uploadParentId);
      input.value = "";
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
      onDuplicateNode(node);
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
    <Menu>
      <MenuContextTrigger class="block">
        <TreeItem value={node.id} branch={isFolder}>
          <TreeItemLabel
            data-folder-id={isFolder ? node.id : undefined}
            data-drop-target={isFolder && dropFolderId === node.id
              ? ""
              : undefined}
            class="hover:bg-hover flex h-6 cursor-pointer items-center gap-1.5 rounded px-1.5 text-[13px] select-none {selected
              ? 'bg-pressed text-foreground font-medium'
              : 'text-foreground/90'} {isFolder && dropFolderId === node.id
              ? 'ring-ring bg-hover ring-1'
              : ''}"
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
              <TreeItemIndicator
                class="text-muted-foreground grid size-3.5 shrink-0 place-items-center"
              >
                <ChevronRight class="size-3" aria-hidden="true" />
              </TreeItemIndicator>
              {#if expandedFolders.includes(node.id)}
                <FolderOpen
                  class="text-muted-foreground size-3.5 shrink-0"
                  aria-hidden="true"
                />
              {:else}
                <Folder
                  class="text-muted-foreground size-3.5 shrink-0"
                  aria-hidden="true"
                />
              {/if}
            {:else}
              <span class="w-3.5 shrink-0"></span>
              <File
                class="text-muted-foreground size-3.5 shrink-0"
                aria-hidden="true"
              />
            {/if}

            {#if renamingId === node.id}
              <input
                type="text"
                aria-label="Rename {node.name}"
                bind:value={renameValue}
                class="border-ring bg-background h-5 min-w-0 flex-1 rounded border px-1 text-xs outline-none"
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
                class="min-w-0 flex-1 truncate"
                data-node-id={node.id}
                data-folder-id={isFolder ? node.id : undefined}
                >{node.name}</span
              >
              {#if workspace.dirtyIds[node.id]}
                <span
                  class="bg-primary size-1.5 shrink-0 rounded-full"
                  title="Unsaved changes"
                  aria-hidden="true"
                ></span>
              {/if}
            {/if}
          </TreeItemLabel>

          {#if isFolder}
            <TreeGroup class="ps-3">
              {@render renderNodes(node.children)}
            </TreeGroup>
          {/if}
        </TreeItem>
      </MenuContextTrigger>

      <MenuContent class="w-48">
        <div
          class="text-muted-foreground truncate px-2 py-1 text-[11px] font-medium"
        >
          {node.name}
        </div>
        <MenuSeparator />
        {#if !isFolder}
          <MenuItem
            value="open"
            onSelect={() => workspace.openFile(node.id, true)}
          >
            Open
          </MenuItem>
          {#if hasSourcePreview(node.path)}
            <MenuItem
              value="preview"
              onSelect={() => workspace.previewSource(node.id)}
            >
              Preview source
            </MenuItem>
          {/if}
        {/if}
        {#if workspace.canWrite}
          <MenuItem
            value="new-file"
            onSelect={() => {
              workspace.createEntryRequest = { kind: "text" };
            }}
          >
            New file…
          </MenuItem>
          <MenuItem
            value="new-folder"
            onSelect={() => {
              workspace.createEntryRequest = { kind: "folder" };
            }}
          >
            New folder…
          </MenuItem>
          <MenuItem
            value="upload"
            onSelect={() => triggerUpload(isFolder ? node.id : node.parentId)}
          >
            Upload files…
          </MenuItem>
          <MenuSeparator />
          <MenuItem value="duplicate" onSelect={() => onDuplicateNode(node)}>
            Duplicate
          </MenuItem>
        {/if}
        <MenuItem value="copy-path" onSelect={() => copyText(node.path)}>
          Copy path
        </MenuItem>
        <MenuItem value="copy-name" onSelect={() => copyText(node.name)}>
          Copy name
        </MenuItem>
        {#if !isFolder}
          <MenuItem
            value="download"
            onSelect={() => {
              window.open(
                `/api/sources/${workspace.projectId}/${node.id}`,
                "_blank",
              );
            }}
          >
            Download
          </MenuItem>
        {/if}
        {#if workspace.canWrite}
          <MenuSeparator />
          <MenuItem
            value="cut"
            onSelect={() => {
              cutNodeId = node.id;
            }}
          >
            Cut
          </MenuItem>
          {#if cutNodeId && cutNodeId !== node.id}
            <MenuItem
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
            </MenuItem>
          {/if}
          <MenuItem value="rename" onSelect={() => startRename(node)}>
            Rename…
          </MenuItem>
          <MenuItem
            value="delete"
            class="text-destructive"
            onSelect={() => {
              pendingDelete = node;
            }}
          >
            Delete
          </MenuItem>
        {/if}
      </MenuContent>
    </Menu>
  {/each}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="bg-background flex h-full min-h-0 flex-col"
  role="region"
  aria-label="Project files"
  onkeydown={handleTreeKeyDown}
  onpointerdown={handleTreePointerDown}
>
  <input
    bind:this={uploadInput}
    type="file"
    multiple
    class="hidden"
    onchange={handleFileInput}
  />

  <div class="min-h-0 flex-1 overflow-auto p-1.5">
    <Tree
      aria-label="Project files"
      expanded={expandedFolders}
      onExpandedChange={(next) => {
        expandedFolders = next;
      }}
      class="space-y-0.5"
    >
      {@render renderNodes(tree)}
      {#each workspace.outputPaths as path (path)}
        <TreeItem value={`output:${path}`} branch={false}>
          <TreeItemLabel
            class="text-foreground/90 hover:bg-hover flex h-6 cursor-pointer items-center gap-1.5 rounded px-1.5 text-left text-[13px]"
            onclick={() => workspace.openOutput(path, false)}
            ondblclick={() => workspace.openOutput(path, true)}
            onpointerdown={(e) =>
              workspace.dragOutput(path, e, e.currentTarget)}
          >
            <FileOutput
              class="text-muted-foreground size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate">{path}</span>
            <span
              class="bg-muted text-muted-foreground rounded px-1 text-[10px]"
            >
              output
            </span>
          </TreeItemLabel>
        </TreeItem>
      {/each}
    </Tree>
  </div>
</div>

<AlertDialog
  open={Boolean(pendingDelete)}
  onOpenChange={(open) => {
    if (!open) pendingDelete = null;
  }}
>
  <AlertDialogBackdrop class="fixed inset-0 z-50 bg-black/50" />
  <AlertDialogContent
    class="border-border bg-popover fixed inset-0 z-50 m-auto h-fit w-[min(24rem,calc(100vw-2rem))] rounded-xl border p-5 shadow-xl"
  >
    <AlertDialogTitle class="text-sm font-semibold">
      Delete {pendingDelete?.path}?
    </AlertDialogTitle>
    <AlertDialogDescription class="text-muted-foreground mt-1 text-xs">
      This permanently removes {pendingDelete?.path} from the project.
    </AlertDialogDescription>
    <div class="mt-4 flex justify-end gap-2">
      <AlertDialogClose>
        {#snippet render({ props })}
          <Button {...props} variant="outline" size="sm">Cancel</Button>
        {/snippet}
      </AlertDialogClose>
      <Button
        variant="destructive"
        size="sm"
        onclick={async () => {
          const target = pendingDelete;
          pendingDelete = null;
          if (target) await onDeleteNode(target.id);
        }}
      >
        Delete
      </Button>
    </div>
  </AlertDialogContent>
</AlertDialog>
