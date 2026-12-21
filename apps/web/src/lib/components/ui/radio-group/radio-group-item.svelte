<script lang="ts">
  import { Radio as Primitive, RadioIndicator } from "@ui-sdk/svelte/radio";
  import type { ComponentProps } from "svelte";

  import styles from "./radio-group.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.radio} {className}" {...rest}>
  <RadioIndicator class={styles.indicator} />
</Primitive>
