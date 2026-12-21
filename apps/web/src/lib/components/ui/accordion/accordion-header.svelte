<script lang="ts">
  import { AccordionHeader as Primitive } from "@ui-sdk/svelte/accordion";
  import type { ComponentProps } from "svelte";

  import styles from "./accordion.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.header} {className}" {...rest} />
