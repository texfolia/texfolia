import { File, Folder, FolderOpen } from "@lucide/solid";
import { createMemo, For, Show } from "solid-js";

import { MenuContextTrigger } from "~/components/ui/dropdown-menu";
import {
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
} from "~/components/ui/tree";
import { type Draft, draftId } from "~/lib/projects/file-actions";
import type { ProjectNode } from "~/lib/projects/paths";
import type { ProjectFilesDrag } from "~/primitives/project-files-selection";
import { useProject } from "~/providers/project-provider";

import { InlineNameInput } from "./inline-file-name";
import type { ProjectMenuController } from "./project-context-menu";
import { ProjectFilesSelectionItem } from "./project-files-selection";

// Tree values of compile outputs, which sit beside the sources.
export const outputPrefix = "out:";
// Tree values of the rows that show where a drag will drop.
const previewPrefix = "drop-preview:";

// The part of a row the lasso measures, filling the row past its indent.
const rowBoxClass =
  "flex min-w-0 flex-1 items-center gap-2 self-stretch [&>svg]:text-muted-foreground";
const iconClass = "size-4 shrink-0";
const inputClass =
  "bg-background border-ring aria-invalid:border-destructive h-6 min-w-0 flex-1 border px-1 text-sm outline-none select-text";

type FileTree = {
  root: ProjectNode;
  nodes: Map<string, ProjectNode>;
  menu: ProjectMenuController;
  draft?: Draft;
  editing: string | null;
  editError: string;
  cutIds: ReadonlySet<string>;
  drag?: ProjectFilesDrag;
  onFocus: (node: ProjectNode) => void;
};

export function ProjectFileRows(props: FileTree) {
  const children = createMemo(() => {
    const groups = new Map<string, ProjectNode[]>();
    function add(node: ProjectNode) {
      if (!node.parentId) return;
      const group = groups.get(node.parentId);
      if (group) group.push(node);
      else groups.set(node.parentId, [node]);
    }
    for (const node of props.nodes.values()) add(node);
    const target = props.drag?.target;
    if (target)
      for (const id of props.drag?.ids ?? []) {
        const node = props.nodes.get(id);
        if (node && node.parentId !== target)
          add({ ...node, id: previewPrefix + id, parentId: target });
      }
    for (const group of groups.values())
      group.sort(
        (a, b) =>
          Number(b.kind === "folder") - Number(a.kind === "folder") ||
          a.name.localeCompare(b.name),
      );
    return groups;
  });
  return <Row node={props.root} tree={props} groups={children()} />;
}

function Row(row: {
  node: ProjectNode;
  tree: FileTree;
  groups: Map<string, ProjectNode[]>;
}) {
  const project = useProject();
  const tree = row.tree;
  const label = () =>
    row.node.parentId === null ? project.name : row.node.name;
  return (
    <MenuContextTrigger
      controller={tree.menu}
      payload={row.node}
      render={(trigger) => (
        <TreeItem
          {...trigger}
          value={row.node.id}
          branch={row.node.kind === "folder"}
          data-node-id={row.node.id}
          data-drop-target={tree.drag?.target === row.node.id ? "" : undefined}
          class="data-drop-target:bg-accent/40"
          onFocus={() => tree.onFocus(row.node)}
        >
          <TreeItemLabel
            data-cut={tree.cutIds.has(row.node.id) ? "" : undefined}
            data-moving={tree.drag?.ids.includes(row.node.id) ? "" : undefined}
            data-node-id={row.node.id}
          >
            {(state) => (
              <ProjectFilesSelectionItem
                value={row.node.id}
                class={rowBoxClass}
              >
                <Show
                  when={state.branch}
                  fallback={<File class={iconClass} aria-hidden="true" />}
                >
                  <TreeItemIndicator />
                  <Show
                    when={state.expanded}
                    fallback={<Folder class={iconClass} aria-hidden="true" />}
                  >
                    <FolderOpen class={iconClass} aria-hidden="true" />
                  </Show>
                </Show>
                <Show when={tree.editing !== row.node.id}>
                  <span class="truncate">{label()}</span>
                </Show>
                <InlineNameInput
                  value={row.node.id}
                  class={inputClass}
                  aria-label={`Rename ${label()}`}
                  aria-invalid={tree.editError ? "true" : undefined}
                />
              </ProjectFilesSelectionItem>
            )}
          </TreeItemLabel>
          <Show when={row.node.kind === "folder"}>
            <TreeGroup>
              <Show when={tree.draft?.parentId === row.node.id}>
                <DraftTreeItem draft={tree.draft!} error={tree.editError} />
              </Show>
              <For
                each={row.groups.get(row.node.id)}
                keyed={(child) => child.id}
              >
                {(child) => (
                  <Show
                    when={!child().id.startsWith(previewPrefix)}
                    fallback={<DropPreviewTreeItem node={child()} />}
                  >
                    <Row node={child()} tree={tree} groups={row.groups} />
                  </Show>
                )}
              </For>
              <Show when={row.node.parentId === null}>
                <BuildOutputs />
              </Show>
            </TreeGroup>
          </Show>
        </TreeItem>
      )}
    />
  );
}

function DraftTreeItem(props: { draft: Draft; error: string }) {
  return (
    <TreeItem value={draftId}>
      <TreeItemLabel>
        <Show
          when={props.draft.kind === "folder"}
          fallback={<File class={iconClass} aria-hidden="true" />}
        >
          <Folder class={iconClass} aria-hidden="true" />
        </Show>
        <InlineNameInput
          value={draftId}
          class={inputClass}
          aria-label={
            props.draft.kind === "folder" ? "New folder name" : "New file name"
          }
          aria-invalid={props.error ? "true" : undefined}
        />
      </TreeItemLabel>
    </TreeItem>
  );
}

// Where a dragged node lands if it's dropped now, among the target folder's
// sorted rows.
function DropPreviewTreeItem(props: { node: ProjectNode }) {
  return (
    <TreeItem value={props.node.id} disabled aria-hidden="true">
      <TreeItemLabel class="border-ring bg-accent/60 border border-dashed">
        <span class={rowBoxClass}>
          <Show
            when={props.node.kind === "folder"}
            fallback={<File class={iconClass} aria-hidden="true" />}
          >
            <Folder class={iconClass} aria-hidden="true" />
          </Show>
          <span class="truncate">{props.node.name}</span>
        </span>
      </TreeItemLabel>
    </TreeItem>
  );
}

function BuildOutputs() {
  const project = useProject();
  return (
    <For
      each={project.preview.build()?.artifacts?.files ?? []}
      keyed={(file) => file.path}
    >
      {(output) => (
        <TreeItem value={`${outputPrefix}${output().path}`}>
          <TreeItemLabel
            onPointerDown={(event) =>
              project.dragOutput(output().path, event, event.currentTarget)
            }
          >
            <File class={iconClass} aria-hidden="true" />
            <span>{output().path}</span>
            <span class="text-muted-foreground text-xs">output</span>
          </TreeItemLabel>
        </TreeItem>
      )}
    </For>
  );
}
