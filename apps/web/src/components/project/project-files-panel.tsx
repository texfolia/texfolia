import { createHotkeys } from "@tanstack/solid-hotkeys";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  createFileInputController,
  FileInput,
  FileInputDropzone,
} from "@ui-sdk/solid/file-input";
import { createMemo, createSignal, createEffect, For, Show } from "solid-js";

import {
  createMenuController,
  MenuContextTrigger,
} from "~/components/ui/dropdown-menu";
import { Tree } from "~/components/ui/tree";
import {
  createProjectFiles,
  type FileQuestion,
  folderFor,
} from "~/lib/projects/file-actions";
import type { ProjectNode } from "~/lib/projects/paths";
import { fileShortcuts, alternateFileDelete } from "~/lib/projects/shortcuts";
import { isWithin } from "~/lib/projects/tree-actions";
import { hasSourcePreview } from "~/lib/source-files";
import type { ProjectFilesDrag } from "~/primitives/project-files-selection";
import { useProject } from "~/providers/project-provider";

import { InlineName } from "./inline-file-name";
import {
  type ProjectContextAction,
  ProjectContextMenu,
} from "./project-context-menu";
import { ProjectFileRows, outputPrefix } from "./project-file-rows";
import {
  ProjectFilesSelection,
  ProjectFilesSelectionLasso,
} from "./project-files-selection";

function droppedOn(target: EventTarget | null | undefined) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId
    : undefined;
}

export function ProjectFilesPanel() {
  const project = useProject();
  const menu = createMenuController<ProjectNode>();
  const picker = createFileInputController();
  const confirmFile = createConfirm<FileQuestion>();
  const files = createProjectFiles(project, confirmFile);
  const { nodesById, root, editing, editError, error } = files;
  const { fileSelection: picked, setFileSelection: setPicked } = project;
  const [drag, setDrag] = createSignal<ProjectFilesDrag>();
  const dropTarget = () => drag()?.target;
  let surface: HTMLElement | undefined;
  const [focused, setFocused] = createSignal<ProjectNode>();
  // Folders start expanded, so the tree keeps the ones someone closed.
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(
    new Set(),
  );
  let pickerParentId: string | undefined;

  createEffect(project.activePanelId, (id) => {
    const node = id ? nodesById().get(id) : undefined;
    setPicked(id && (node || id.startsWith(outputPrefix)) ? [id] : []);
    if (!node) return;
    const parents = new Set<string>();
    let parent = node.parentId;
    while (parent && !parents.has(parent)) {
      parents.add(parent);
      parent = nodesById().get(parent)?.parentId ?? null;
    }
    setCollapsed(
      (current) => new Set([...current].filter((id) => !parents.has(id))),
    );
  });
  const folderIds = createMemo(() =>
    [...nodesById().values()]
      .filter((node) => node.kind === "folder")
      .map((node) => node.id),
  );
  // A closed folder opens while a drag is over it, to show where it drops.
  const expanded = createMemo(() =>
    folderIds().filter((id) => !collapsed().has(id) || id === dropTarget()),
  );

  // Only project nodes below the root can be selected: not the root, the
  // compile outputs or a draft.
  function isSelectable(id: string) {
    return id !== root()?.id && nodesById().has(id);
  }

  function canMoveInto(ids: string[], parentId: string) {
    const byId = nodesById();
    return (
      byId.get(parentId)?.kind === "folder" &&
      ids.every((id) => !isWithin(byId, parentId, id)) &&
      ids.some((id) => byId.get(id)?.parentId !== parentId)
    );
  }

  // The folder a drag at this point drops into: the folder row under the
  // pointer, the folder holding the file row under it, or the project root.
  function dropFolderAt(x: number, y: number, ids: string[]) {
    const hit = surface?.ownerDocument.elementFromPoint(x, y);
    if (!hit || !surface?.contains(hit)) return undefined;
    const node = nodesById().get(droppedOn(hit) ?? "") ?? root();
    if (!node) return undefined;
    const parentId = folderFor(node);
    return canMoveInto(ids, parentId) ? parentId : undefined;
  }

  function dragSource(id: string, event: PointerEvent, label: HTMLElement) {
    const node = nodesById().get(id);
    if (!node || editing() === id) return;
    // Read-only files can still be dragged into the dock, which supplies their preview.
    if (node.kind !== "folder") project.dragFile(id, event, label);
    if (!node.parentId || !project.state.canWrite) return;
    const ids = files.targetIds(node);
    return { ids, preview: node.kind === "folder" };
  }

  function expand(parentId: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(parentId);
      return next;
    });
  }

  function dropFiles(ids: string[], parentId: string) {
    expand(parentId);
    void files.move(ids, parentId);
  }

  function setExpanded(open: string[]) {
    const keep = new Set(open);
    setCollapsed(new Set(folderIds().filter((id) => !keep.has(id))));
  }

  function handleAction(
    action: ProjectContextAction,
    node: ProjectNode,
  ): unknown {
    switch (action) {
      case "open":
        if (node.kind !== "folder") project.openFile(node.id, true);
        return;
      case "preview":
        if (node.kind !== "folder") project.previewSource(node.id);
        return;
      case "copy":
        return files.copy(node, "copy");
      case "copy-path":
        return navigator.clipboard.writeText(files.paths().get(node.id) ?? "/");
      case "copy-name":
        return navigator.clipboard.writeText(
          node.parentId === null ? project.name : node.name,
        );
      case "download":
        return files.download(node);
      case "expand-all":
        setCollapsed(new Set<string>());
        return;
      case "collapse-all":
        setCollapsed(new Set(folderIds()));
        return;
    }
    if (!project.state.canWrite) return;
    switch (action) {
      case "undo":
        return files.undo();
      case "redo":
        return files.redo();
      case "new-file":
      case "new-folder": {
        const parentId = folderFor(node);
        expand(parentId);
        return files.newEntry(
          action === "new-file" ? "text" : "folder",
          parentId,
        );
      }
      case "upload":
        pickerParentId = folderFor(node);
        picker.open();
        return;
      case "cut":
        return files.copy(node, "cut");
      case "paste":
        return files.paste(node);
      case "duplicate":
        return files.duplicate(node);
      case "gitignore":
        return files.ignore(node.id);
      case "rename":
        if (node.parentId) files.startEdit(node.id);
        return;
      case "delete":
        return files.remove(node);
    }
  }

  const [treeFocused, setTreeFocused] = createSignal(false);
  const shortcut = (action: keyof typeof fileShortcuts) => () => {
    const node = focused() ?? root();
    if (node && (focused() || action === "undo" || action === "redo"))
      void handleAction(action, node);
  };
  createHotkeys(
    [
      ...Object.entries(fileShortcuts).map(([id, hotkey]) => ({
        hotkey,
        callback: shortcut(id as keyof typeof fileShortcuts),
      })),
      { hotkey: alternateFileDelete, callback: shortcut("delete") },
    ],
    () => ({
      enabled: treeFocused() && editing() === null,
      ignoreInputs: true,
    }),
  );
  return (
    <>
      <MenuContextTrigger
        controller={menu}
        payload={root()}
        class="flex h-full min-h-0 flex-col select-none"
      >
        <FileInput
          aria-label="Upload files"
          class="min-h-0 max-w-none flex-1 gap-0"
          multiple
          controller={picker}
          disabled={!project.state.canWrite || files.uploading()}
          onValueChange={(_, details) => {
            details.cancel();
            const dropNode = nodesById().get(
              droppedOn(details.event?.target) ?? "",
            );
            const parentId =
              details.reason === "picker"
                ? pickerParentId
                : dropNode && folderFor(dropNode);
            pickerParentId = undefined;
            void files.upload(details.added, parentId);
          }}
        >
          <FileInputDropzone class="data-dragging:bg-muted flex min-h-0 flex-1 flex-col items-stretch gap-0 overflow-y-auto rounded-none border-0 p-0 text-start">
            <ProjectFilesSelection
              ref={(el: HTMLElement) => (surface = el)}
              class="relative shrink-0 grow overflow-hidden"
              role="group"
              aria-label="Project file selection"
              dragSource={dragSource}
              dropFolderAt={dropFolderAt}
              onDragChange={setDrag}
              onMove={dropFiles}
              value={files.selected()}
              onValueChange={(value) => setPicked(value)}
              selectable={isSelectable}
            >
              <InlineName
                editing={editing()}
                onEditingChange={(id) => {
                  if (id === null) files.endEdit();
                }}
                value={(id) => nodesById().get(id)?.name ?? ""}
                commit={files.commitName}
              >
                <Tree
                  aria-label="Project files"
                  class={[
                    "max-w-none gap-0 [&_[data-slot=tree-group]]:mt-0 [&_[data-slot=tree-group]]:gap-0",
                    "[&_[data-slot=tree-label]]:h-6 [&_[data-slot=tree-label]]:min-h-6 [&_[data-slot=tree-label]]:rounded-none [&_[data-slot=tree-label]]:py-0 [&_[data-slot=tree-label]]:text-[13px]",
                    "[&_[data-slot=tree-label]:is([data-cut],[data-moving])]:opacity-50",
                    "[&_[data-slot=tree-label]:hover]:bg-hover [&_[data-slot=tree-label]:is([data-selected],:has([data-lassoed]))]:bg-pressed",
                    "[&_[data-slot=tree-item]:focus-visible>[data-slot=tree-label]]:outline-ring [&_[data-slot=tree-item]:focus-visible>[data-slot=tree-label]]:outline [&_[data-slot=tree-item]:focus-visible>[data-slot=tree-label]]:-outline-offset-1",
                  ]}
                  mode="multiple"
                  value={picked().filter(
                    (id) => id.startsWith(outputPrefix) || isSelectable(id),
                  )}
                  onValueChange={(value) =>
                    setPicked(value.filter((id) => isSelectable(id)))
                  }
                  onHighlight={(value, { event }) => {
                    if (
                      event instanceof KeyboardEvent &&
                      !event.shiftKey &&
                      !event.metaKey &&
                      !event.ctrlKey
                    )
                      setPicked(isSelectable(value) ? [value] : []);
                  }}
                  expanded={expanded()}
                  onExpandedChange={setExpanded}
                  onFocusIn={() => setTreeFocused(true)}
                  onFocusOut={(event) => {
                    if (
                      !event.currentTarget.contains(event.relatedTarget as Node)
                    )
                      setTreeFocused(false);
                  }}
                  onAction={(value, { event }) => {
                    // Shift and Ctrl or Command clicks select, without opening.
                    if (
                      (event instanceof MouseEvent ||
                        event instanceof KeyboardEvent) &&
                      (event.shiftKey || event.metaKey || event.ctrlKey)
                    )
                      return;
                    const keep =
                      event instanceof KeyboardEvent ||
                      (event instanceof MouseEvent && event.detail >= 2);
                    if (value.startsWith(outputPrefix)) {
                      setPicked([value]);
                      project.openOutput(
                        value.slice(outputPrefix.length),
                        keep,
                      );
                      return;
                    }
                    const node = nodesById().get(value);
                    if (node && node.kind !== "folder") {
                      setPicked([node.id]);
                      project.openFile(node.id, keep);
                    }
                  }}
                >
                  <Show when={root()}>
                    {(rootNode) => (
                      <ProjectFileRows
                        root={rootNode()}
                        nodes={nodesById()}
                        menu={menu}
                        draft={files.draft()}
                        editing={editing()}
                        editError={editError()}
                        drag={drag()}
                        cutIds={files.cutIds()}
                        onFocus={setFocused}
                      />
                    )}
                  </Show>
                </Tree>
              </InlineName>
              <ProjectFilesSelectionLasso class="border-ring bg-ring/10 pointer-events-none absolute border" />
            </ProjectFilesSelection>
            <Show when={editError() || error()}>
              <p role="alert" class="text-destructive px-2 py-1 text-xs">
                {editError() || error()}
              </p>
            </Show>
          </FileInputDropzone>
        </FileInput>
      </MenuContextTrigger>

      <ProjectContextMenu
        controller={menu}
        projectName={project.name}
        canWrite={project.state.canWrite}
        canPaste={files.canPaste()}
        canUndo={files.canUndo()}
        canRedo={files.canRedo()}
        canPreview={(node) =>
          hasSourcePreview(files.paths().get(node.id) ?? "")
        }
        onAction={handleAction}
      />

      <AlertDialog controller={confirmFile.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<FileQuestion>>
          {(state) => (
            <>
              <AlertDialogTitle>
                {state.payload?.action} {state.payload?.label}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                <For each={state.payload?.risks ?? []}>
                  {(risk) => <span class="block">{risk}</span>}
                </For>
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose
                  data-agent-confirm={
                    state.payload?.action === "Delete"
                      ? `Deletes ${state.payload.label} for everyone working on this project`
                      : undefined
                  }
                  data-variant="solid"
                  value="confirm"
                >
                  {state.payload?.action === "Move" ? "Move anyway" : "Delete"}
                </AlertDialogClose>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
