<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./breadcrumb.module.css";

  interface Props extends HTMLAttributes<HTMLSpanElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<span
  data-slot="breadcrumb-page"
  aria-current="page"
  class="{styles.page} {className}"
  {...rest}
>
  {@render children?.()}
</span>
