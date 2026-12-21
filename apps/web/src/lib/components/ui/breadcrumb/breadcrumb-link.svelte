<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";

  import styles from "./breadcrumb.module.css";

  interface Props extends HTMLAnchorAttributes {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<a data-slot="breadcrumb-link" class="{styles.link} {className}" {...rest}>
  {@render children?.()}
</a>
