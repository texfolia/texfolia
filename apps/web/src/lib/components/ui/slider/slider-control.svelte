<script lang="ts">
  import { SliderControl as Primitive } from "@ui-sdk/svelte/slider";
  import type { ComponentProps } from "svelte";

  import styles from "./slider.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.control} {className}" {...rest} />
