import { useHotkeys } from "@tanstack/react-hotkeys";
import { useQueryClient } from "@tanstack/react-query";
import { ClientOnly } from "@tanstack/react-router";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable";
import { useEffect, useState } from "react";

import { LogoMark } from "#components/logo-mark.tsx";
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

import { ProjectDialogs } from "./dialogs.tsx";
import { ProjectDock } from "./dock.tsx";
import { ProjectFooter } from "./footer.tsx";
import { ProjectHeader } from "./header.tsx";
import { ProjectMobileWorkspace } from "./mobile-workspace.tsx";
import { PanelSlot, WorkspacePanels } from "./panels.tsx";
import { ProjectPresenceScope } from "./presence-scope.tsx";
import type { SidebarDrop } from "./sidebar-drag.ts";
import { WorkspaceSidebars } from "./sidebars.tsx";

import dockStyles from "#components/ui/dock/dock.module.css";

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
      <main className="flex h-dvh flex-col overflow-clip">
        <ProjectHeader commands={commands} />
        <ClientOnly fallback={<OpeningWorkspace />}>
          <WorkspaceBody commands={commands} />
        </ClientOnly>
      </main>
      <ProjectDialogs />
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
      <ProjectPresenceScope>
        <WorkspaceSidebars preview={preview}>
          <Resizable
            aria-label="Editor and bottom panel"
            onLayoutCommit={(sizes) => {
              if (sizes.length === 2)
                workspace.updateBottom({ size: sizes[1] });
            }}
            orientation="vertical"
            className="flex min-h-0 flex-1 flex-col"
          >
            <ResizablePanel
              minSize={20}
              className="flex min-h-0 min-w-0 flex-col overflow-hidden"
            >
              <ProjectDock commands={commands} onPreview={setPreview} />
            </ResizablePanel>
            {bottom.open && (
              <>
                <ResizableHandle
                  aria-label="Resize bottom panel"
                  className={dockStyles.splitHandle}
                />
                <ResizablePanel
                  defaultSize={bottom.size}
                  minSize={12}
                  className="flex min-h-0 min-w-0 flex-col overflow-hidden"
                >
                  <PanelSlot id="problems" />
                </ResizablePanel>
              </>
            )}
          </Resizable>
        </WorkspaceSidebars>
      </ProjectPresenceScope>
      <ProjectFooter commands={commands} preview={preview} />
    </WorkspacePanels>
  );
}

/** Keys that the source and visual editors handle themselves. */
const editorKeys = new Set<WorkspaceCommandId>([
  "editor.undo",
  "editor.redo",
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
