<script lang="ts">
  import { SegmentedControlItem as Primitive } from "@ui-sdk/svelte/segmented-control";
  import type { ComponentProps } from "svelte";

  import styles from "./segmented-control.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.item} {className}" {...rest} />
