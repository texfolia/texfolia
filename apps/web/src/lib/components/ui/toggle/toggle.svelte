<script lang="ts">
  import { Toggle as Primitive } from "@ui-sdk/svelte/toggle";
  import type { ComponentProps } from "svelte";

  import styles from "./toggle.module.css";

  type Props = ComponentProps<typeof Primitive> & {
    variant?: "default" | "outline";
    size?: "sm" | "default";
  };

  let {
    pressed = $bindable(),
    variant = "default",
    size = "default",
    class: className = "",
    ...rest
  }: Props = $props();
</script>

<Primitive
  bind:pressed
  data-variant={variant}
  data-size={size}
  class="{styles.toggle} {className}"
  {...rest}
/>
