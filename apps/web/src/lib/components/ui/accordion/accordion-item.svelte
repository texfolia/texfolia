<script lang="ts">
  import { AccordionItem as Primitive } from "@ui-sdk/svelte/accordion";
  import type { ComponentProps } from "svelte";

  import styles from "./accordion.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.item} {className}" {...rest} />
