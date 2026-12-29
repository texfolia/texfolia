import { useHotkeys } from "@tanstack/react-hotkeys";
import { useQueryClient } from "@tanstack/react-query";
import { ClientOnly } from "@tanstack/react-router";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable";
import { useEffect, useState } from "react";

import type {
  WorkspaceCommandId,
  WorkspaceCommands,
} from "#lib/projects/commands.ts";
import { useProjectAnalysis } from "#lib/projects/project-analysis.ts";
import { projectCommands } from "#lib/projects/project-commands.ts";
import { useProjectRoom } from "#lib/projects/project-room.ts";
import {
  useWorkspace,
  useWorkspaceState,
  WorkspaceContext,
} from "#lib/projects/workspace-context.ts";
import {
  ProjectWorkspaceState,
  type WorkspaceOptions,
} from "#lib/projects/workspace-state.ts";

import { LogoMark } from "../icons/logo-mark.tsx";
import { ProjectDialogs } from "./project-dialogs.tsx";
import { ProjectDock } from "./project-dock.tsx";
import { ProjectFooter } from "./project-footer.tsx";
import { ProjectHeader } from "./project-header.tsx";
import { ProjectMobileWorkspace } from "./project-mobile-workspace.tsx";
import { ProjectPresenceScope } from "./project-presence-scope.tsx";
import { WorkspaceSidebars } from "./project-sidebar.tsx";
import type { SidebarDrop } from "./sidebar-drag.ts";
import { PanelSlot, WorkspacePanels } from "./workspace-panels.tsx";

import dockStyles from "#lib/components/ui/dock/dock.module.css";
import styles from "./project-panels.module.css";

/** An open project. Give it the project's id as its key. */
export function ProjectWorkspace(
  options: Omit<WorkspaceOptions, "queryClient">,
) {
  const queryClient = useQueryClient();
  const [workspace] = useState(
    () => new ProjectWorkspaceState({ ...options, queryClient }),
  );
  const [commands] = useState(() => projectCommands(workspace));

  useProjectAnalysis(workspace);
  useProjectRoom(workspace, workspace);
  useEffect(() => workspace.connectWindow(), [workspace]);

  return (
    <WorkspaceContext value={workspace}>
      <WorkspaceHotkeys commands={commands} />
      <div data-density="compact">
        <main className="flex h-dvh flex-col overflow-hidden">
          <ProjectHeader commands={commands} />
          <ClientOnly fallback={<OpeningWorkspace />}>
            <WorkspaceBody commands={commands} />
          </ClientOnly>
        </main>
        <ProjectDialogs />
      </div>
    </WorkspaceContext>
  );
}

function OpeningWorkspace() {
  return (
    <div role="status" className="grid flex-1 place-items-center">
      <LogoMark className="size-10 animate-pulse motion-reduce:animate-none" />
      <span className="sr-only">Loading workspace…</span>
    </div>
  );
}

function WorkspaceBody({ commands }: { commands: WorkspaceCommands }) {
  const [preview, setPreview] = useState<SidebarDrop | null>(null);
  const compact = useWorkspaceState((state) => state.compact);
  const workspace = useWorkspace();
  const bottom = useWorkspaceState((state) => state.bottom);

  if (compact)
    return (
      <ProjectPresenceScope>
        <ProjectMobileWorkspace />
      </ProjectPresenceScope>
    );
  return (
    <WorkspacePanels>
      <Resizable
        aria-label="Workspace and bottom panel"
        onLayoutCommit={(sizes) => {
          if (sizes.length === 2) workspace.updateBottom({ size: sizes[1] });
        }}
        orientation="vertical"
        className={styles.workspaceMain}
      >
        <ResizablePanel minSize={20} className={styles.workspacePane}>
          <ProjectPresenceScope>
            <WorkspaceSidebars preview={preview}>
              <ProjectDock onPreview={setPreview} />
            </WorkspaceSidebars>
          </ProjectPresenceScope>
        </ResizablePanel>
        {bottom.display === "open" && (
          <>
            <ResizableHandle
              aria-label="Resize bottom panel"
              className={dockStyles.splitHandle}
            />
            <ResizablePanel
              defaultSize={bottom.size}
              minSize={12}
              className={styles.workspacePane}
            >
              <PanelSlot id="problems" />
            </ResizablePanel>
          </>
        )}
      </Resizable>
      <ProjectFooter commands={commands} preview={preview} />
    </WorkspacePanels>
  );
}

/** Keys that the source and visual editors handle themselves. */
const editorKeys = new Set<WorkspaceCommandId>([
  "editor.find",
  "editor.bold",
  "editor.italic",
  "editor.code",
]);

const isField = (target: EventTarget | null) =>
  target instanceof Element && target.matches("input, textarea, select");

function WorkspaceHotkeys({ commands }: { commands: WorkspaceCommands }) {
  const workspace = useWorkspace();
  const isFollowing = useWorkspaceState((state) => Boolean(state.followingId));
  useHotkeys(
    [
      ...commands.list.flatMap(({ id, scope, hotkey }) =>
        hotkey && !editorKeys.has(id)
          ? [
              {
                hotkey,
                callback: (event: KeyboardEvent) => {
                  if (scope === "editor" && isField(event.target)) return;
                  if (commands.run(id)) event.preventDefault();
                },
                // The editors are inputs too, and most used from inside.
                options: { ignoreInputs: false },
              },
            ]
          : [],
      ),
      {
        hotkey: "Escape",
        callback: () => workspace.stopFollowing(),
        options: { enabled: isFollowing, ignoreInputs: true },
      },
    ],
    { preventDefault: false },
  );
  return null;
}
