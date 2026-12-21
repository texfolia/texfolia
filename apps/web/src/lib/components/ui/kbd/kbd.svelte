<script lang="ts">
  import type { Snippet } from "svelte";

  import styles from "./kbd.module.css";

  interface Props {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children }: Props = $props();
</script>

<kbd data-slot="kbd" class="{styles.kbd} {className}">
  {@render children?.()}
</kbd>
