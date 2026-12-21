<script lang="ts">
  import { TabsList as Primitive } from "@ui-sdk/svelte/tabs";
  import type { ComponentProps } from "svelte";

  import styles from "./tabs.module.css";

  type Props = ComponentProps<typeof Primitive> & {
    variant?: "default" | "underline";
  };

  let { variant = "default", class: className = "", ...rest }: Props = $props();
</script>

<Primitive data-variant={variant} class="{styles.list} {className}" {...rest} />
