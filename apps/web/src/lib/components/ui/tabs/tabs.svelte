<script lang="ts">
  import { Tabs as Primitive } from "@ui-sdk/svelte/tabs";
  import type { ComponentProps } from "svelte";

  import styles from "./tabs.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { value = $bindable(), class: className = "", ...rest }: Props = $props();
</script>

<Primitive bind:value class="{styles.tabs} {className}" {...rest} />
