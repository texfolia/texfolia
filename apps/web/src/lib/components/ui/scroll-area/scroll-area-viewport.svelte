<script lang="ts">
  import { ScrollAreaViewport as Primitive } from "@ui-sdk/svelte/scroll-area";
  import type { ComponentProps } from "svelte";

  import styles from "./scroll-area.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.viewport} {className}" {...rest} />
