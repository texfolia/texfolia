<script lang="ts">
  import { CollapsiblePanel as Primitive } from "@ui-sdk/svelte/collapsible";
  import type { ComponentProps } from "svelte";

  import styles from "./collapsible.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.panel} {className}" {...rest} />
