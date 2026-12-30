import { type CSSProperties, type ReactNode, useEffect } from "react";

import { personColor } from "#lib/editor/person-color.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { activeFileId } from "#lib/projects/workspace-state.ts";

/**
 * Opens the files that the person being followed goes to, and frames the
 * workspace in their color. The editor of each file follows their cursor.
 */
export function ProjectPresenceScope({ children }: { children: ReactNode }) {
  const workspace = useWorkspace();
  const following = useWorkspaceState(({ collaborators, followingId }) =>
    collaborators.find(({ clientId }) => clientId === followingId),
  );
  // A file that was just created can be missing here for a moment.
  const fileId = useProject(
    ({ nodes }) => nodes.find(({ id }) => id === following?.nodeId)?.id,
  );

  useEffect(() => {
    if (!fileId) return;
    workspace.openFile(fileId);
    const opened = workspace.store.subscribe(() => {
      const active = activeFileId(workspace.state);
      if (active && active !== fileId) workspace.stopFollowing();
    });
    return () => opened.unsubscribe();
  }, [workspace, fileId]);

  return (
    <div
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden"
      style={
        following &&
        ({ "--follow-color": personColor(following.userId) } as CSSProperties)
      }
    >
      {children}
      {following && (
        <>
          <div
            className="pointer-events-none absolute inset-0 z-20 shadow-[inset_0_0_0_1.5px_var(--follow-color)]"
            aria-hidden="true"
          />
          <button
            type="button"
            className="absolute end-3 bottom-3 z-30 flex items-center gap-2 rounded-md bg-[color-mix(in_oklab,var(--follow-color)_72%,black)] px-2.5 py-1 text-xs font-medium text-white shadow-md"
            onClick={() => workspace.stopFollowing()}
          >
            <span>Following {following.name}</span>
            <kbd className="rounded bg-white/20 px-1 py-0.5 text-[10px]">
              Esc
            </kbd>
          </button>
        </>
      )}
    </div>
  );
}
