import { Show, type ParentProps } from "solid-js";

import { PresenceScopeRoot, useProjectPresence } from "./project-presence";

export function ProjectPresenceScope(props: ParentProps<{ class?: string }>) {
  const presence = useProjectPresence();
  return (
    <PresenceScopeRoot
      class={[
        "relative flex min-h-0 flex-1 flex-col data-following:after:pointer-events-none data-following:after:absolute data-following:after:inset-0 data-following:after:z-20 data-following:after:shadow-[inset_0_0_0_1.5px_var(--follow-color)]",
        props.class,
      ]}
      style={{ "--follow-color": presence.following()?.color }}
    >
      {props.children}
      <Show when={presence.following()}>
        {(person) => (
          <span
            class="pointer-events-none absolute end-3 bottom-3 z-30 flex items-center gap-1.5 rounded-sm bg-[color-mix(in_oklab,var(--follow-color)_72%,black)] px-2 py-0.5 text-[11px] font-medium text-white [&_kbd]:rounded-sm [&_kbd]:bg-white/18 [&_kbd]:px-1 [&_kbd]:text-[10px]"
            aria-hidden="true"
          >
            Following {person().name}
            <kbd>Esc</kbd>
          </span>
        )}
      </Show>
    </PresenceScopeRoot>
  );
}
