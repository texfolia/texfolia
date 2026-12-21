<script lang="ts">
  import { Avatar as Primitive } from "@ui-sdk/svelte/avatar";
  import type { ComponentProps } from "svelte";

  import styles from "./avatar.module.css";

  type Props = ComponentProps<typeof Primitive> & {
    size?: "xs" | "sm" | "default" | "lg";
  };

  let { size = "default", class: className = "", ...rest }: Props = $props();
</script>

<Primitive data-size={size} class="{styles.avatar} {className}" {...rest} />
