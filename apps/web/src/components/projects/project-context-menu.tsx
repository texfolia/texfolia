import {
  type createMenuController,
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "@ui-sdk/solid/menu";
import { Show } from "solid-js";

import type { ProjectNode } from "~/features/projects/paths";

export type ProjectContextAction =
  | "open"
  | "preview"
  | "new-file"
  | "new-folder"
  | "upload"
  | "cut"
  | "copy"
  | "paste"
  | "duplicate"
  | "copy-path"
  | "copy-name"
  | "download"
  | "gitignore"
  | "expand-all"
  | "collapse-all"
  | "rename"
  | "delete"
  | "undo"
  | "redo";

export const projectShortcuts = {
  cut: "mod+x",
  copy: "mod+c",
  paste: "mod+v",
  duplicate: "mod+d",
  "copy-path": "mod+alt+c",
  rename: "f2",
  delete: "delete mod+backspace",
  undo: "mod+z",
  redo: "mod+shift+z",
} as const satisfies Partial<Record<ProjectContextAction, string>>;

// These open an editor or a dialog, which needs the menu closed and focus back first.
const afterClose = new Set<ProjectContextAction>([
  "new-file",
  "new-folder",
  "rename",
  "delete",
  "undo",
  "redo",
]);

export type ProjectMenuController = ReturnType<
  typeof createMenuController<ProjectNode>
>;

export function ProjectContextMenu(props: {
  controller: ProjectMenuController;
  projectName: string;
  canWrite: boolean;
  canPaste: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canPreview: (node: ProjectNode) => boolean;
  onAction: (action: ProjectContextAction, node: ProjectNode) => unknown;
}) {
  let deferred: (() => unknown) | undefined;

  return (
    <Menu
      controller={props.controller}
      onAction={(value) => {
        const node = props.controller.getPayload();
        if (!node) return;
        const action = value as ProjectContextAction;
        if (afterClose.has(action)) {
          deferred = () => props.onAction(action, node);
          return;
        }
        return props.onAction(action, node);
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        const run = deferred;
        deferred = undefined;
        run?.();
      }}
    >
      <MenuContent<ProjectNode>>
        {(state) => (
          <Show when={state.payload}>
            {(node) => {
              const isRoot = () => node().parentId === null;
              const isFolder = () => node().kind === "folder";
              const canEdit = () => props.canWrite && !isRoot();
              return (
                <>
                  <MenuGroup>
                    <MenuGroupLabel>
                      {isRoot() ? props.projectName : node().name}
                    </MenuGroupLabel>
                    <Show when={!isFolder()}>
                      <MenuItem value="open">Open</MenuItem>
                      <Show when={props.canPreview(node())}>
                        <MenuItem value="preview">Preview source</MenuItem>
                      </Show>
                    </Show>
                  </MenuGroup>
                  <Show when={props.canWrite}>
                    <Show when={!isFolder()}>
                      <MenuSeparator />
                    </Show>
                    <MenuGroup>
                      <MenuItem value="new-file">New file…</MenuItem>
                      <MenuItem value="new-folder">New folder…</MenuItem>
                      <MenuItem value="upload">Upload files…</MenuItem>
                    </MenuGroup>
                  </Show>
                  <MenuSeparator />
                  <MenuGroup>
                    <Show when={canEdit()}>
                      <MenuItem value="cut" shortcut={projectShortcuts.cut}>
                        Cut
                      </MenuItem>
                    </Show>
                    <Show when={!isRoot()}>
                      <MenuItem value="copy" shortcut={projectShortcuts.copy}>
                        Copy
                      </MenuItem>
                    </Show>
                    <Show when={props.canWrite}>
                      <MenuItem
                        value="paste"
                        shortcut={projectShortcuts.paste}
                        disabled={!props.canPaste}
                      >
                        Paste
                      </MenuItem>
                    </Show>
                    <Show when={canEdit()}>
                      <MenuItem
                        value="duplicate"
                        shortcut={projectShortcuts.duplicate}
                      >
                        Duplicate
                      </MenuItem>
                    </Show>
                  </MenuGroup>
                  <MenuSeparator />
                  <MenuGroup>
                    <MenuItem
                      value="copy-path"
                      shortcut={projectShortcuts["copy-path"]}
                    >
                      Copy path
                    </MenuItem>
                    <MenuItem value="copy-name">Copy name</MenuItem>
                    <Show when={!isFolder()}>
                      <MenuItem value="download">Download</MenuItem>
                    </Show>
                  </MenuGroup>
                  <Show when={isFolder() || canEdit()}>
                    <MenuSeparator />
                    <MenuGroup>
                      <Show when={canEdit() && node().name !== ".gitignore"}>
                        <MenuItem value="gitignore">Add to .gitignore</MenuItem>
                      </Show>
                      <Show when={isFolder()}>
                        <MenuItem value="expand-all">Expand all</MenuItem>
                        <MenuItem value="collapse-all">Collapse all</MenuItem>
                      </Show>
                    </MenuGroup>
                  </Show>
                  <Show when={props.canWrite}>
                    <MenuSeparator />
                    <MenuGroup>
                      <MenuItem
                        value="undo"
                        shortcut={projectShortcuts.undo}
                        disabled={!props.canUndo}
                      >
                        Undo move
                      </MenuItem>
                      <MenuItem
                        value="redo"
                        shortcut={projectShortcuts.redo}
                        disabled={!props.canRedo}
                      >
                        Redo move
                      </MenuItem>
                    </MenuGroup>
                  </Show>
                  <Show when={canEdit()}>
                    <MenuSeparator />
                    <MenuGroup>
                      <MenuItem
                        value="rename"
                        shortcut={projectShortcuts.rename}
                      >
                        Rename…
                      </MenuItem>
                      <MenuItem
                        data-agent-confirm="Moves this project to the trash"
                        value="delete"
                        shortcut={projectShortcuts.delete}
                      >
                        Delete
                      </MenuItem>
                    </MenuGroup>
                  </Show>
                </>
              );
            }}
          </Show>
        )}
      </MenuContent>
    </Menu>
  );
}
