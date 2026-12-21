<script lang="ts">
  import { NavigationMenuLink as Primitive } from "@ui-sdk/svelte/navigation-menu";
  import type { ComponentProps } from "svelte";

  import styles from "./navigation-menu.module.css";

  type Props = ComponentProps<typeof Primitive> & {
    variant?: "top" | "panel" | "footer";
  };

  let { variant = "top", class: className = "", ...rest }: Props = $props();

  const variantClass = $derived(
    variant === "panel"
      ? styles.panelLink
      : variant === "footer"
        ? styles.footerLink
        : styles.link,
  );
</script>

<Primitive class="{variantClass} {className}" {...rest} />
