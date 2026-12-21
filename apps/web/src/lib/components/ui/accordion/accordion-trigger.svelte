<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";
  import { AccordionTrigger as Primitive } from "@ui-sdk/svelte/accordion";
  import type { ComponentProps, Snippet } from "svelte";

  import styles from "./accordion.module.css";

  type Props = Omit<ComponentProps<typeof Primitive>, "children"> & {
    children?: Snippet;
  };

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<Primitive class="{styles.trigger} {className}" {...rest}>
  <span>{@render children?.()}</span>
  <ChevronDown class={styles.indicator} aria-hidden="true" />
</Primitive>
