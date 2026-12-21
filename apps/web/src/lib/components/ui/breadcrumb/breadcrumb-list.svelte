<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLOlAttributes } from "svelte/elements";

  import styles from "./breadcrumb.module.css";

  interface Props extends HTMLOlAttributes {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<ol data-slot="breadcrumb-list" class="{styles.list} {className}" {...rest}>
  {@render children?.()}
</ol>
