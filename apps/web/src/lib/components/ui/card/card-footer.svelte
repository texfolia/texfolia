<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./card.module.css";

  interface Props extends HTMLAttributes<HTMLElement> {
    bar?: boolean;
    class?: string;
    children?: Snippet;
  }

  let {
    bar = false,
    class: className = "",
    children,
    ...rest
  }: Props = $props();
</script>

<footer
  data-slot="card-footer"
  class="{bar ? styles.footerBar : styles.footer} {className}"
  {...rest}
>
  {@render children?.()}
</footer>
