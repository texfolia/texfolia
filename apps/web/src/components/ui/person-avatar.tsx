import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/solid/avatar";
import { Show } from "solid-js";

export function initials(name: string) {
  return (
    name
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || "?"
  );
}

// A steady color per person, mixed toward the page so it suits either theme.
export function personTint(key: string) {
  let hash = 0x811c9dc5;
  for (const char of key)
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  const hue = (hash >>> 0) % 360;
  return {
    background: `color-mix(in oklab, oklch(0.75 0.14 ${hue}) 45%, var(--ui-background))`,
    color: `color-mix(in oklab, oklch(0.5 0.14 ${hue}) 75%, var(--ui-foreground))`,
  };
}

export function PersonAvatar(props: {
  id: string;
  name: string;
  image?: string | null;
  class?: string;
}) {
  return (
    <Avatar
      class={[
        "grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold",
        props.class ?? "size-7 text-[11px]",
      ]}
      style={personTint(props.id)}
      aria-hidden="true"
    >
      <Show when={props.image}>
        {(src) => <AvatarImage src={src()} alt="" />}
      </Show>
      <AvatarFallback>{initials(props.name)}</AvatarFallback>
    </Avatar>
  );
}
