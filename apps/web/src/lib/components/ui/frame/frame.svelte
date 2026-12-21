<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./frame.module.css";

  interface Props extends HTMLAttributes<HTMLElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<section data-slot="frame" class="{styles.frame} {className}" {...rest}>
  {@render children?.()}
</section>
