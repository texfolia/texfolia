<script lang="ts">
  import { ToggleGroup as Primitive } from "@ui-sdk/svelte/toggle";
  import type { ComponentProps } from "svelte";

  import styles from "./toggle.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { value = $bindable(), class: className = "", ...rest }: Props = $props();
</script>

<Primitive bind:value class="{styles.group} {className}" {...rest} />
