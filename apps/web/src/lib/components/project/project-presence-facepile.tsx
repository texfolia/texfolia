import type { CSSProperties } from "react";

import * as Tooltip from "#lib/components/ui/tooltip.tsx";
import { initialsOf } from "#lib/initials.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import styles from "./project-presence-facepile.module.css";

const maxFaces = 4;

export function ProjectPresenceFacepile() {
  const workspace = useWorkspace();
  const people = useWorkspaceState(({ collaborators }) => collaborators);
  const followingName = useWorkspaceState((state) => state.followingName);
  if (people.length === 0) return null;
  const extra = people.slice(maxFaces);

  return (
    <div
      role="group"
      aria-label="Active collaborators"
      className={styles.facepile}
    >
      {people.slice(0, maxFaces).map(({ clientId, name, color }) => (
        <Tooltip.Root key={clientId}>
          <Tooltip.Trigger
            aria-label={`Follow ${name}`}
            aria-pressed={followingName === name}
            style={{ "--person-color": color } as CSSProperties}
            className={styles.button}
            onClick={() => workspace.toggleFollow(name)}
          >
            <span className={styles.face}>{initialsOf(name)}</span>
          </Tooltip.Trigger>
          <Tooltip.Content side="bottom">{name}</Tooltip.Content>
        </Tooltip.Root>
      ))}
      {extra.length > 0 && (
        <span
          className={styles.extra}
          title={extra.map(({ name }) => name).join(", ")}
        >
          +{extra.length}
        </span>
      )}
    </div>
  );
}
