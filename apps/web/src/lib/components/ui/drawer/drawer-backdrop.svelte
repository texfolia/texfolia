<script lang="ts">
  import { DrawerBackdrop as Primitive } from "@ui-sdk/svelte/drawer";
  import type { ComponentProps } from "svelte";

  import styles from "./drawer.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.backdrop} {className}" {...rest} />
