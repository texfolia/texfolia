<script lang="ts">
  import { RadioGroup as Primitive } from "@ui-sdk/svelte/radio";
  import type { ComponentProps } from "svelte";

  import styles from "./radio-group.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { value = $bindable(), class: className = "", ...rest }: Props = $props();
</script>

<Primitive bind:value class="{styles.group} {className}" {...rest} />
