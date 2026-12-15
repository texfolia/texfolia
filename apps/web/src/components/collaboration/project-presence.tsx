import { Avatar, AvatarFallback } from "@ui-sdk/solid/avatar";
import { createParts } from "@ui-sdk/solid/primitive";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip";
import {
  createContext,
  createSignal,
  For,
  Show,
  useContext,
  type ParentProps,
} from "solid-js";

import {
  useCollaborators,
  useFollowing,
  type Collaborator,
} from "~/features/collaboration/presence";
import { useProject } from "~/providers/project-provider";

import { presence } from "./presence-primitive";

import styles from "~/styles/presence.module.css";

const {
  Root: PresenceRoot,
  List: PresenceList,
  Person: PresenceAvatar,
  Scope: PresenceScopeRoot,
} = createParts(presence, {
  list: "div",
  person: "button",
  scope: "div",
});

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

type PresenceContext = {
  people: () => Collaborator[];
  following: () => Collaborator | undefined;
};

const Context = createContext<PresenceContext>();

/** Shares who's here, and who's followed, with the title bar and the editor. */
export function ProjectPresence(props: ParentProps) {
  const people = useCollaborators();
  const [value, setValue] = createSignal<string | null>(null);
  const following = useFollowing(people, value);
  return (
    <Context value={{ people, following }}>
      <PresenceRoot
        people={people()}
        value={value()}
        onValueChange={(next) => setValue(next)}
      >
        {props.children}
      </PresenceRoot>
    </Context>
  );
}

function usePresence() {
  const value = useContext(Context);
  if (!value) throw new Error("ProjectPresence is missing.");
  return value;
}

const shown = 4;

export function PresenceFacepile() {
  const presence = usePresence();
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

/** The pane a followed person drives, framed in their color. */
export function PresenceScope(props: ParentProps<{ class?: string }>) {
  const presence = usePresence();
  return (
    <PresenceScopeRoot
      class={[styles.scope, props.class]}
      style={{ "--follow-color": presence.following()?.color }}
    >
      {props.children}
      <Show when={presence.following()}>
        {(person) => (
          <span class={styles.followLabel} aria-hidden="true">
            Following {person().name}
            <kbd>Esc</kbd>
          </span>
        )}
      </Show>
    </PresenceScopeRoot>
  );
}
