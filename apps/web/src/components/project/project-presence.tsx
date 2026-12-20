import { createParts } from "@ui-sdk/solid/primitive";
import {
  createContext,
  createSignal,
  type ParentProps,
  useContext,
} from "solid-js";

import {
  type Collaborator,
  useCollaborators,
  useFollowing,
} from "~/lib/collaboration/presence";

import { presence } from "../../primitives/presence";

export const {
  Root: PresenceRoot,
  List: PresenceList,
  Person: PresenceAvatar,
  Scope: PresenceScopeRoot,
} = createParts(presence, {
  list: "div",
  person: "button",
  scope: "div",
});

type PresenceContext = {
  people: () => Collaborator[];
  following: () => Collaborator | undefined;
};

const Context = createContext<PresenceContext>();

export function useProjectPresence() {
  const value = useContext(Context);
  if (!value) throw new Error("ProjectPresence is missing.");
  return value;
}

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
