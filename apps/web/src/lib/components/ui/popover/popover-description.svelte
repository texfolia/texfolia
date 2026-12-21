<script lang="ts">
  import { PopoverDescription as Primitive } from "@ui-sdk/svelte/popover";
  import type { ComponentProps } from "svelte";

  import styles from "./popover.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.description} {className}" {...rest} />
