import { createEffect, createMemo, createSignal } from "solid-js";
import * as Y from "yjs";

import type { CollaborativeFile } from "~/features/collaboration/file";
import type { Person } from "~/features/collaboration/protocol";
import { useProject } from "~/providers/project-provider";

export type Collaborator = {
  value: string;
  label: string;
  name: string;
  color: string;
  nodeId?: string;
};

const keyOf = (person: Pick<Person, "name" | "color">) =>
  `${person.color} ${person.name}`.trim();

function localUser(files: Iterable<CollaborativeFile>) {
  for (const file of files) {
    const user = file.awareness.getLocalState()?.user as
      | Pick<Person, "name" | "color">
      | undefined;
    if (user) return user;
  }
  return undefined;
}

/** Everyone else with a file of this project open, from its live documents. */
export function useCollaborators() {
  const project = useProject();
  const [version, setVersion] = createSignal(0);

  createEffect(
    () => [...project.openDocuments().values()],
    (files) => {
      const bump = () => setVersion((value) => value + 1);
      const unsubscribe = files.map((file) => file.subscribe(bump));
      return () => unsubscribe.forEach((stop) => stop());
    },
  );

  return createMemo<Collaborator[]>(() => {
    version();
    const files = [...project.openDocuments().values()];
    const self = localUser(files);
    const people = new Map<string, Collaborator>();
    for (const file of files) {
      const status = file.getStatus();
      if (!status.connected) continue;
      // People carry no id, so two with the same name and color drop only one: ours.
      let skipSelf = Boolean(self);
      for (const person of status.people) {
        const key = keyOf(person);
        if (skipSelf && self && key === keyOf(self)) {
          skipSelf = false;
          continue;
        }
        const name = person.name.trim() || "Collaborator";
        const value = people.has(key) ? `${key} ${people.size}` : key;
        people.set(value, {
          value,
          label: name,
          name,
          color: person.color,
          nodeId: person.nodeId,
        });
      }
      break;
    }
    const sorted = [...people.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const seen = new Map<string, number>();
    return sorted.map((person) => {
      const count = (seen.get(person.name) ?? 0) + 1;
      seen.set(person.name, count);
      if (count === 1) return person;
      const name = `${person.name} ${count}`;
      return { ...person, name, label: name };
    });
  });
}

function cursorLine(file: CollaborativeFile, person: Collaborator) {
  for (const [client, state] of file.awareness.getStates()) {
    if (client === file.awareness.clientID) continue;
    const user = state.user as Pick<Person, "name" | "color"> | undefined;
    const head = (state.cursor as { head?: unknown } | null)?.head;
    if (!user || !head || !person.value.startsWith(keyOf(user))) continue;
    const position = Y.createAbsolutePositionFromRelativePosition(
      Y.createRelativePositionFromJSON(head),
      file.doc,
    );
    if (!position) return undefined;
    return file.text.toString().slice(0, position.index).split("\n").length;
  }
  return undefined;
}

/** Keeps the editor on a followed person's file and cursor. */
export function useFollowing(
  people: () => Collaborator[],
  following: () => string | null,
) {
  const project = useProject();
  const followed = createMemo(() =>
    people().find((person) => person.value === following()),
  );

  createEffect(
    () => followed()?.nodeId,
    (nodeId) => {
      if (nodeId && project.filesById().has(nodeId)) project.openFile(nodeId);
    },
  );

  createEffect(
    () => {
      const person = followed();
      const file = person?.nodeId
        ? project.openDocuments().get(person.nodeId)
        : undefined;
      return person && file ? { person, file } : undefined;
    },
    (target) => {
      if (!target) return;
      const { person, file } = target;
      let last: number | undefined;
      const follow = () => {
        const line = cursorLine(file, person);
        if (!line || line === last || !person.nodeId) return;
        last = line;
        project.revealFile(person.nodeId, { kind: "line", line });
      };
      follow();
      file.awareness.on("change", follow);
      return () => file.awareness.off("change", follow);
    },
  );

  return followed;
}
