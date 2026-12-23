import type { CSSProperties, ReactNode } from "react";

import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

/** Frames the workspace in the color of the person being followed. */
export function ProjectPresenceScope({ children }: { children: ReactNode }) {
  const workspace = useWorkspace();
  const following = useWorkspaceState(({ collaborators, followingName }) =>
    collaborators.find(({ name }) => name === followingName),
  );

  return (
    <div
      className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden"
      style={
        following && ({ "--follow-color": following.color } as CSSProperties)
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
