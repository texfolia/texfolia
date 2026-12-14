import type { ComponentProps } from "@solidjs/web";
import { Button as Root } from "@ui-sdk/solid/button";
import { merge, omit } from "solid-js";

import styles from "~/styles/controls.module.css";

export type ButtonProps = ComponentProps<typeof Root> & {
  variant?:
    | "default"
    | "outline"
    | "secondary"
    | "ghost"
    | "destructive"
    | "link";
  size?:
    | "default"
    | "xs"
    | "sm"
    | "lg"
    | "icon"
    | "icon-xs"
    | "icon-sm"
    | "icon-lg";
};

export function Button(props: ButtonProps) {
  const rest = omit(props, "variant", "size", "render");
  return (
    <Root
      {...rest}
      data-variant={props.variant ?? "default"}
      data-size={props.size ?? "default"}
      class={(state) => [
        styles.button,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
      // A composed trigger or close button needs its own slot for focus and dismissal.
      render={(part, state) => {
        const slotted = merge(part, {
          get "data-slot"() {
            return props["data-slot"] ?? part["data-slot"];
          },
        });
        return props.render ? (
          props.render(slotted, state)
        ) : (
          <button type="button" {...slotted} />
        );
      }}
    />
  );
}
