<script lang="ts">
  import { Check } from "@lucide/svelte";
  import { SelectItem as Primitive } from "@ui-sdk/svelte/select";
  import type { ComponentProps, Snippet } from "svelte";

  import styles from "./select.module.css";

  type Props = Omit<ComponentProps<typeof Primitive>, "children" | "value"> & {
    value: string;
    children?: Snippet;
  };

  let { value, class: className = "", children, ...rest }: Props = $props();
</script>

<Primitive {value} class="{styles.item} {className}" {...rest}>
  <span class={styles.itemCheck} aria-hidden="true">
    <Check />
  </span>
  <span class={styles.itemLabel}>
    {@render children?.()}
  </span>
</Primitive>
