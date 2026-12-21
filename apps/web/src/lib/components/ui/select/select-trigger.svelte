<script lang="ts">
  import { ChevronsUpDown } from "@lucide/svelte";
  import { SelectTrigger as Primitive } from "@ui-sdk/svelte/select";
  import type { ComponentProps, Snippet } from "svelte";

  import styles from "./select.module.css";

  type Props = Omit<ComponentProps<typeof Primitive>, "children"> & {
    size?: "sm" | "default";
    children?: Snippet;
  };

  let {
    size = "default",
    class: className = "",
    children,
    ...rest
  }: Props = $props();
</script>

<Primitive data-size={size} class="{styles.trigger} {className}" {...rest}>
  {@render children?.()}
  <ChevronsUpDown class={styles.chevron} aria-hidden="true" />
</Primitive>
