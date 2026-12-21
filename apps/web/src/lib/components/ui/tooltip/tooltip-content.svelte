<script lang="ts">
  import { TooltipContent as Primitive } from "@ui-sdk/svelte/tooltip";
  import type { ComponentProps } from "svelte";

  import styles from "./tooltip.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.content} {className}" {...rest} />
