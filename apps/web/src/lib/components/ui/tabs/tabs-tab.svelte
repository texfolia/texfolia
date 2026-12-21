<script lang="ts">
  import { TabsTab as Primitive } from "@ui-sdk/svelte/tabs";
  import type { ComponentProps } from "svelte";

  import styles from "./tabs.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.tab} {className}" {...rest} />
