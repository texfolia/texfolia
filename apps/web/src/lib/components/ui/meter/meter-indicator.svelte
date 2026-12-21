<script lang="ts">
  import { MeterIndicator as Primitive } from "@ui-sdk/svelte/meter";
  import type { ComponentProps } from "svelte";

  import styles from "./meter.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.indicator} {className}" {...rest} />
