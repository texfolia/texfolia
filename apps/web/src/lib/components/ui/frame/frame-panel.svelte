<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./frame.module.css";

  interface Props extends HTMLAttributes<HTMLDivElement> {
    flush?: boolean;
    class?: string;
    children?: Snippet;
  }

  let {
    flush = false,
    class: className = "",
    children,
    ...rest
  }: Props = $props();
</script>

<div
  data-slot="frame-panel"
  class="{styles.panel} {flush ? styles.panelFlush : ''} {className}"
  {...rest}
>
  {@render children?.()}
</div>
