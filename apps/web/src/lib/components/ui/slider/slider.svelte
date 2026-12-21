<script lang="ts">
  import { Slider as Primitive } from "@ui-sdk/svelte/slider";
  import type { ComponentProps } from "svelte";

  import styles from "./slider.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { value = $bindable(), class: className = "", ...rest }: Props = $props();
</script>

<Primitive bind:value class="{styles.slider} {className}" {...rest} />
