<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";
  import { CollapsibleTrigger as Primitive } from "@ui-sdk/svelte/collapsible";
  import type { ComponentProps, Snippet } from "svelte";

  import styles from "./collapsible.module.css";

  type Props = Omit<ComponentProps<typeof Primitive>, "children"> & {
    showChevron?: boolean;
    children?: Snippet;
  };

  let {
    showChevron = true,
    class: className = "",
    children,
    ...rest
  }: Props = $props();
</script>

<Primitive class="{styles.trigger} {className}" {...rest}>
  <span>{@render children?.()}</span>
  {#if showChevron}
    <ChevronRight class={styles.chevron} aria-hidden="true" />
  {/if}
</Primitive>
