<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLLiAttributes } from "svelte/elements";

  import styles from "./breadcrumb.module.css";

  interface Props extends HTMLLiAttributes {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<li data-slot="breadcrumb-item" class="{styles.item} {className}" {...rest}>
  {@render children?.()}
</li>
