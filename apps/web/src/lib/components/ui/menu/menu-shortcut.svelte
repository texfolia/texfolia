<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./menu.module.css";

  interface Props extends HTMLAttributes<HTMLElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<span data-slot="menu-shortcut" class="{styles.shortcut} {className}" {...rest}>
  {@render children?.()}
</span>
