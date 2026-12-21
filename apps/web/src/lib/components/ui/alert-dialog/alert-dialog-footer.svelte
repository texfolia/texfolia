<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./alert-dialog.module.css";

  interface Props extends HTMLAttributes<HTMLElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<div
  data-slot="alert-dialog-footer"
  class="{styles.footer} {className}"
  {...rest}
>
  {@render children?.()}
</div>
