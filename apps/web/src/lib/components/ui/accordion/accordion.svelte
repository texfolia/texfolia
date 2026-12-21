<script lang="ts">
  import { Accordion as Primitive } from "@ui-sdk/svelte/accordion";
  import type { ComponentProps } from "svelte";

  import styles from "./accordion.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { value = $bindable(), class: className = "", ...rest }: Props = $props();
</script>

<Primitive bind:value class="{styles.accordion} {className}" {...rest} />
