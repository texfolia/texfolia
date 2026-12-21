<script lang="ts">
  import type { Snippet } from "svelte";

  import styles from "./badge.module.css";

  export type BadgeVariant =
    | "default"
    | "secondary"
    | "outline"
    | "info"
    | "success"
    | "warning"
    | "error";

  export type BadgeSize = "sm" | "default" | "lg";

  interface Props {
    variant?: BadgeVariant;
    size?: BadgeSize;
    class?: string;
    children?: Snippet;
  }

  let {
    variant = "default",
    size = "default",
    class: className = "",
    children,
  }: Props = $props();
</script>

<span
  data-slot="badge"
  data-variant={variant}
  data-size={size}
  class="{styles.badge} {className}"
>
  {@render children?.()}
</span>
