import { Avatar, AvatarFallback } from "@ui-sdk/solid/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip";
import { For, Show } from "solid-js";

import { useProject } from "~/providers/project-provider";

import {
  PresenceAvatar,
  PresenceList,
  useProjectPresence,
} from "./project-presence";

import styles from "~/styles/presence.module.css";

const shown = 4;

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function ProjectPresenceFacepile() {
  const presence = useProjectPresence();
  const project = useProject();
  const extra = () => presence.people().slice(shown);

  return (
    <Show when={presence.people().length > 0}>
      <PresenceList aria-label="Collaborators" class={styles.facepile}>
        <For
          each={presence.people().slice(0, shown)}
          keyed={(person) => person.value}
        >
          {(person) => {
            const file = () => {
              const id = person().nodeId;
              return id ? project.paths().get(id) : undefined;
            };
            return (
              <Tooltip>
                <TooltipTrigger
                  render={(trigger) => (
                    <PresenceAvatar
                      {...trigger}
                      value={person().value}
                      aria-label={`Follow ${person().name}`}
                      class={styles.person}
                      style={{ "--person-color": person().color }}
                    >
                      <Avatar class={styles.avatar} aria-hidden="true">
                        <AvatarFallback>
                          {initials(person().name)}
                        </AvatarFallback>
                      </Avatar>
                    </PresenceAvatar>
                  )}
                />
                <TooltipContent side="bottom" class={styles.tooltip}>
                  <span class={styles.tooltipName}>{person().name}</span>
                  <Show when={file()}>
                    {(path) => (
                      <span class={styles.tooltipFile}>in {path()}</span>
                    )}
                  </Show>
                </TooltipContent>
              </Tooltip>
            );
          }}
        </For>
        <Show when={extra().length > 0}>
          <span
            class={styles.more}
            title={extra()
              .map((person) => person.name)
              .join(", ")}
          >
            +{extra().length}
          </span>
        </Show>
      </PresenceList>
    </Show>
  );
}
