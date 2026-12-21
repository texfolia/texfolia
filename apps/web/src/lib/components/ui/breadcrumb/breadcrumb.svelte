<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./breadcrumb.module.css";

  interface Props extends HTMLAttributes<HTMLElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<nav
  aria-label="Breadcrumb"
  data-slot="breadcrumb"
  class="{styles.breadcrumb} {className}"
  {...rest}
>
  {@render children?.()}
</nav>
