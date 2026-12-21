<script lang="ts">
  import {
    ScrollAreaScrollbar as Primitive,
    ScrollAreaThumb,
  } from "@ui-sdk/svelte/scroll-area";
  import type { ComponentProps } from "svelte";

  import styles from "./scroll-area.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.scrollbar} {className}" {...rest}>
  <ScrollAreaThumb class={styles.thumb} />
</Primitive>
