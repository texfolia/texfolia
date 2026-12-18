import { Show, type ParentProps } from "solid-js";

import { PresenceScopeRoot, useProjectPresence } from "./project-presence";

import styles from "./project-presence.module.css";

export function ProjectPresenceScope(props: ParentProps<{ class?: string }>) {
  const presence = useProjectPresence();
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
