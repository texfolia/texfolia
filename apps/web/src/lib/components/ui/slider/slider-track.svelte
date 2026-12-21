<script lang="ts">
  import { SliderTrack as Primitive } from "@ui-sdk/svelte/slider";
  import type { ComponentProps } from "svelte";

  import styles from "./slider.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.track} {className}" {...rest} />
