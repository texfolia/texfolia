<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./card.module.css";

  interface Props extends HTMLAttributes<HTMLParagraphElement> {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<p
  data-slot="card-description"
  class="{styles.description} {className}"
  {...rest}
>
  {@render children?.()}
</p>
