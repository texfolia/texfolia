<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./empty.module.css";

  interface Props extends HTMLAttributes<HTMLDivElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<div
  data-slot="empty-media"
  aria-hidden="true"
  class="{styles.media} {className}"
  {...rest}
>
  {@render children?.()}
</div>
