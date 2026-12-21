<script lang="ts">
  import { X } from "@lucide/svelte";
  import { DrawerClose as Primitive } from "@ui-sdk/svelte/drawer";
  import type { ComponentProps, Snippet } from "svelte";

  import styles from "./drawer.module.css";

  type Props = Omit<ComponentProps<typeof Primitive>, "children"> & {
    children?: Snippet;
  };

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<Primitive class="{styles.close} {className}" {...rest}>
  {#if children}
    {@render children()}
  {:else}
    <X aria-hidden="true" />
  {/if}
</Primitive>
