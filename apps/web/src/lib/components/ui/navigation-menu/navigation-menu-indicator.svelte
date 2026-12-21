<script lang="ts">
  import { NavigationMenuIndicator as Primitive } from "@ui-sdk/svelte/navigation-menu";
  import type { ComponentProps } from "svelte";

  import styles from "./navigation-menu.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.indicator} {className}" {...rest} />
