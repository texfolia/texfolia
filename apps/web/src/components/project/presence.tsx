import type { CSSProperties } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#components/ui/tooltip.tsx";
import { personColor } from "#lib/editor/person-color.ts";
import { initialsOf } from "#lib/initials.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

const maxFaces = 4;

export function ProjectPresenceFacepile() {
  const workspace = useWorkspace();
  const people = useWorkspaceState(({ collaborators }) => collaborators);
  const followingId = useWorkspaceState((state) => state.followingId);
  if (people.length === 0) return null;
  const extra = people.slice(maxFaces);

  return (
    <div
      role="group"
      aria-label="Active collaborators"
      className="flex items-center"
    >
      {people.slice(0, maxFaces).map(({ clientId, userId, name }) => (
        <Tooltip key={clientId}>
          <TooltipTrigger
            aria-label={`Follow ${name}`}
            aria-pressed={followingId === clientId}
            style={{ "--person-color": personColor(userId) } as CSSProperties}
            className="group/face -ms-1 inline-grid size-6.5 place-items-center rounded-full outline-none first:ms-0"
            onClick={() => workspace.toggleFollow(clientId)}
          >
            <span className="ring-background grid size-5.5 place-items-center rounded-full bg-[color-mix(in_oklab,var(--person-color)_30%,var(--sidebar))] text-[0.625rem] font-semibold ring-1 group-focus-visible/face:ring-2 group-focus-visible/face:ring-(--person-color) group-aria-pressed/face:ring-2 group-aria-pressed/face:ring-(--person-color)">
              {initialsOf(name)}
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom">{name}</TooltipContent>
        </Tooltip>
      ))}
      {extra.length > 0 && (
        <span
          className="bg-muted text-muted-foreground ring-background -ms-1 grid size-5.5 place-items-center rounded-full text-[0.625rem] font-medium ring-1"
          title={extra.map(({ name }) => name).join(", ")}
        >
          +{extra.length}
        </span>
      )}
    </div>
  );
}
