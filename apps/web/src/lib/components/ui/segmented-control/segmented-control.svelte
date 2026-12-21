<script lang="ts">
  import {
    SegmentedControl as Primitive,
    SegmentedControlIndicator,
  } from "@ui-sdk/svelte/segmented-control";
  import type { ComponentProps, Snippet } from "svelte";

  import styles from "./segmented-control.module.css";

  type Props = Omit<ComponentProps<typeof Primitive>, "children" | "value"> & {
    value?: string | null;
    children?: Snippet;
  };

  let {
    value = $bindable(),
    class: className = "",
    children,
    ...rest
  }: Props = $props();
</script>

<Primitive bind:value class="{styles.control} {className}" {...rest}>
  <SegmentedControlIndicator class={styles.indicator} />
  {@render children?.()}
</Primitive>
