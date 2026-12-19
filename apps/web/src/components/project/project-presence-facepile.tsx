import { Avatar, AvatarFallback } from "@ui-sdk/solid/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip";
import { For, Show } from "solid-js";

import { useProject } from "~/providers/project-provider";

import {
  PresenceAvatar,
  PresenceList,
  useProjectPresence,
} from "./project-presence";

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
      <PresenceList aria-label="Collaborators" class="flex items-center ps-1">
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
                      class="group/person relative -ms-1 grid size-[1.625rem] place-items-center rounded-full border-0 bg-transparent p-0 outline-none first:ms-0 hover:z-1 focus-visible:z-1 data-following:z-2"
                      style={{ "--person-color": person().color }}
                    >
                      <Avatar
                        class={[
                          "text-foreground grid size-[1.375rem] place-items-center overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--person-color)_30%,var(--chrome))] text-[9.5px] leading-none font-semibold tracking-tight transition-shadow duration-120 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
                          "shadow-[0_0_0_2px_var(--chrome),inset_0_0_0_1.5px_var(--person-color)] group-focus-visible/person:shadow-[0_0_0_2px_var(--chrome),0_0_0_4px_var(--ui-ring)] group-data-following/person:shadow-[0_0_0_2px_var(--chrome),0_0_0_3.5px_var(--person-color)]",
                        ]}
                        aria-hidden="true"
                      >
                        <AvatarFallback>
                          {initials(person().name)}
                        </AvatarFallback>
                      </Avatar>
                    </PresenceAvatar>
                  )}
                />
                <TooltipContent
                  side="bottom"
                  class="flex-col items-start gap-0"
                >
                  <span class="font-medium">{person().name}</span>
                  <Show when={file()}>
                    {(path) => (
                      <span class="text-muted-foreground text-[11px]">
                        in {path()}
                      </span>
                    )}
                  </Show>
                </TooltipContent>
              </Tooltip>
            );
          }}
        </For>
        <Show when={extra().length > 0}>
          <span
            class="text-muted-foreground ms-1 text-[11px] font-medium tabular-nums"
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
