<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./frame.module.css";

  interface Props extends HTMLAttributes<HTMLHeadingElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<h2 data-slot="frame-title" class="{styles.title} {className}" {...rest}>
  {@render children?.()}
</h2>
